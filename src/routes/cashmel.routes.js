import express from "express";
import multer from "multer";
import { 
  createEntry, 
  uploadExcel, 
  getReport, 
  generatePDFReport,
  getEntry,
  getAllEntries,
  updateEntry
} from "../controllers/cashmel.controller.js";

const router = express.Router();
const upload = multer(); // memory storage

// -------------------------
// Correct Route Ordering
// -------------------------

// Get all entries
router.get("/", getAllEntries);

// Create new entry
router.post("/", upload.none(), createEntry);

// Upload Excel
router.post("/upload-excel", upload.single("file"), uploadExcel);

// Get JSON report
router.get("/report", getReport);

// Generate PDF Report
router.get("/report/pdf", generatePDFReport);

// Update entry by ID
router.post("/:id", upload.none(), updateEntry);

// Get single entry by ID (must be LAST)
router.get("/:id", getEntry);

export default router;
