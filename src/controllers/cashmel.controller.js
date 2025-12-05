import CashMel from "../models/CashMel.js";
import XLSX from "xlsx";
import ejs from "ejs";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import puppeteer from "puppeteer";

export const createEntry = async (req, res, next) => {
  try {
    console.log('createEntry body:', req.body);
    const { date, name, receiptPaymentNo, vyavharType, category, amount } = req.body;
    const panchayatId = req.params.id || req.body.panchayatId || null;

    const entry = await CashMel.create({
      panchayatId,
      date,
      name,
      receiptPaymentNo,
      vyavharType,
      category,
      amount: Number(amount),
    });

    return res.status(201).json({ success: true, data: entry });
  } catch (err) {
    next(err);
  }
};

export const getEntry = async (req, res, next) => {
  try {
    const id = req.params.id;
    if (!id) return res.status(400).json({ success: false, message: 'Missing id' });
    const entry = await CashMel.findById(id).lean();
    if (!entry) return res.status(404).json({ success: false, message: 'Not found' });
    return res.json({ success: true, data: entry });
  } catch (err) {
    next(err);
  }
};

// Get all entries
// Duplicate removed

// Get all entries
export const getAllEntries = async (req, res, next) => {
  try {
    const entries = await CashMel.find({}).sort({ date: -1 }).lean();
    return res.json({ success: true, data: entries });
  } catch (err) {
    next(err);
  }
};

export const updateEntry = async (req, res, next) => {
  try {
    const id = req.params.id;
    if (!id) return res.status(400).json({ success: false, message: 'Missing id' });
    const { date, name, receiptPaymentNo, vyavharType, category, amount } = req.body;
    const update = { date, name, receiptPaymentNo, vyavharType, category };
    if (typeof amount !== 'undefined') update.amount = Number(amount);

    const updated = await CashMel.findByIdAndUpdate(id, update, { new: true }).lean();
    if (!updated) return res.status(404).json({ success: false, message: 'Not found' });
    return res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
};

export const uploadExcel = async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: "No file" });
    const buffer = req.file.buffer;
    const wb = XLSX.read(buffer);
    const ws = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(ws, { header: 0 });

    // rows expected: Date, No, Name, Head, Amount, Type
    const created = [];
    const errors = [];

    // simple mapping table to canonical category names (vargikaran)
    const categoryMap = {
      "મકાન નો વેરો": "makaanVara",
      "મકાન વેરો": "makaanVara",
      "મકાનVara": "makaanVara",
      "વિજળી વેરો": "bijliVerashe",
      "પાણી વેરો": "paniVero",
      "શ્રાધ્ધિ": "other",
    };

    function normalizeType(val) {
      if (!val) return "aavak";
      const v = String(val).toLowerCase();
      if (v.includes("aav") || v.includes("income") || v.includes("આવક")) return "aavak";
      if (v.includes("jav") || v.includes("expense") || v.includes("જાવક")) return "javak";
      return "aavak";
    }

    function parseDate(val) {
      if (!val) return null;
      const s = String(val).trim();
      // if already ISO
      if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s;
      // if DD/MM/YYYY
      if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(s)) {
        const [d, m, y] = s.split("/");
        return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
      }
      // Excel date number
      const n = Number(s);
      if (!isNaN(n)) {
        // Excel epoch: days since 1899-12-31
        const dt = new Date(Date.UTC(1899, 11, 30 + n));
        const y = dt.getUTCFullYear();
        const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
        const d = String(dt.getUTCDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
      }
      return null;
    }

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const dateStrRaw = r.Date || r.date || r.DOB || "";
      const dateISO = parseDate(dateStrRaw);
      const name = r.Name || r.name || "";
      const headRaw = r.Head || r.Head || r.head || r.Head || r['Head '] || "";
      const amount = Number(r.Amount || r.amount || 0);
      const typeRaw = r.Type || r.type || "";
      const type = normalizeType(typeRaw);

      if (!dateISO || !name || !headRaw || !amount) {
        errors.push({ row: i + 2, reason: "Missing required fields", raw: r });
        continue;
      }

      // map head via map or use raw
      const mappedHead = categoryMap[headRaw] || headRaw;

      const entry = await CashMel.create({
        date: dateISO,
        name,
        receiptPaymentNo: r.No || r.no || "",
        vyavharType: type,
        category: mappedHead,
        amount,
      });
      created.push(entry);
    }

    return res.status(201).json({ success: true, createdCount: created.length, errors });
  } catch (err) {
    next(err);
  }
};

export const generatePDFReport = async (req, res, next) => {
  try {
    const { type, from, to } = req.query;
    const q = { isDeleted: false };
    if (type) q.vyavharType = type;
    if (from) q.date = { $gte: from };
    if (to) q.date = q.date ? { ...q.date, $lte: to } : { $lte: to };

    const rows = await CashMel.find(q).sort({ date: 1 }).lean();

    const __filename = fileURLToPath(import.meta.url);
    const __dirname = path.dirname(__filename);

    // If a special form template exists for this type, use it. Otherwise fall back to default report.ejs
    const formTemplatePath = path.join(__dirname, "..", "views", "report_form.ejs");
    const defaultTemplatePath = path.join(__dirname, "..", "views", "report.ejs");

    let templatePath = defaultTemplatePath;
    let templateData = { rows, type, from, to };

    // If user requests a form-like PDF (e.g., aavak/tarij/passbook) and a form template exists, use it
    if (fs.existsSync(formTemplatePath)) {
      // try to detect types that need form template. You can adjust this condition as needed.
      if (type === 'aavak' || type === 'tarij' || type === 'passbook') {
        templatePath = formTemplatePath;

        // If a background image is present alongside the template, embed it as base64 data URI
        const bgImagePath = path.join(__dirname, "..", "views", "report_bg.png");
        if (fs.existsSync(bgImagePath)) {
          const imgBuf = fs.readFileSync(bgImagePath);
          const mime = 'image/png';
          const dataUri = `data:${mime};base64,${imgBuf.toString('base64')}`;
          templateData.imageData = dataUri;
        }
      }
    }

    const html = await ejs.renderFile(templatePath, templateData, { async: true });

    // Launch puppeteer and render PDF
    const browser = await puppeteer.launch({ args: ['--no-sandbox', '--disable-setuid-sandbox'] });
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'networkidle0' });
    const pdfBuffer = await page.pdf({ format: 'A4', printBackground: true });
    await browser.close();

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="report_${Date.now()}.pdf"`);
    return res.send(pdfBuffer);
  } catch (err) {
    next(err);
  }
};

export const getReport = async (req, res, next) => {
  try {
    const { type, from, to } = req.query;
    // naive filter by date string inclusion or ISO comparison if provided
    const q = { isDeleted: false };
    if (type) q.vyavharType = type;
    if (from) q.date = { $gte: from };
    if (to) q.date = q.date ? { ...q.date, $lte: to } : { $lte: to };

    const rows = await CashMel.find(q).sort({ date: 1 }).lean();

    // if client expects JSON preview, return rows
    return res.json({ success: true, rows });
  } catch (err) {
    next(err);
  }
};
