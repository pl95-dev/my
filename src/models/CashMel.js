import mongoose from "mongoose";

const schema = new mongoose.Schema({
  panchayatId: { type: String },
  date: String, // ISO date
  name: String,
  receiptPaymentNo: String,
  vyavharType: { type: String, enum: ["aavak", "javak"] },
  category: String,
  amount: Number,
  createdAt: { type: Date, default: Date.now },
  isDeleted: { type: Boolean, default: false },
});

export default mongoose.model("CashMel", schema);
