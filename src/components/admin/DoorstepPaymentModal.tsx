"use client";

import React, { useEffect, useState } from "react";
import {
  X,
  QrCode,
  DollarSign,
  CheckCircle2,
  ShieldCheck,
  MessageSquare,
  Copy,
  Check,
  Smartphone,
  Banknote,
} from "lucide-react";
import { fetchProUpiIdAction, saveProUpiIdAction } from "@/app/actions/bookingFeeActions";
import { buildUpiUri, upiQrImageUrl, UPI_ID_PATTERN } from "@/lib/jobs/fees";
import { recordPaymentAction, RecordPaymentInput } from "@/app/actions/paymentActions";
import { sendAdminSmsAction } from "@/app/actions/sendMessage";
import { PaymentMethod } from "@/types/database";

export interface DoorstepPaymentModalProps {
  jobId: string;
  customerName: string;
  customerPhone: string;
  societyName: string;
  flatNo: string;
  service: string;
  estimateAmount: number;
  partsAmount: number;
  handlingFee: number;
  platformFeeAmount?: number;
  onClose: () => void;
  recordPayment?: (input: RecordPaymentInput) => Promise<{
    success: boolean;
    invoiceNo?: string;
    error?: string;
  }>;
  isProMode?: boolean;
  onPaymentSuccess?: (
    invoiceNo: string,
    financials?: {
      final_amount: number;
      estimate_amount: number;
      parts_amount: number;
      handling_fee: number;
    }
  ) => void;
}

export function DoorstepPaymentModal({
  jobId,
  customerName,
  customerPhone,
  societyName,
  flatNo,
  service,
  estimateAmount,
  partsAmount,
  handlingFee,
  platformFeeAmount = 0,
  onClose,
  recordPayment = recordPaymentAction,
  isProMode = false,
  onPaymentSuccess,
}: DoorstepPaymentModalProps) {
  const [labor, setLabor] = useState<number>(estimateAmount || 0);
  const [parts, setParts] = useState<number>(partsAmount || 0);
  const [handling, setHandling] = useState<number>(handlingFee || 30);
  const [upiRefNo, setUpiRefNo] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"UPI" | "Cash">("UPI");
  const [isProcessing, setIsProcessing] = useState(false);
  const [successInvoice, setSuccessInvoice] = useState<string | null>(null);
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [smsSending, setSmsSending] = useState(false);
  const [smsNotice, setSmsNotice] = useState<string | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  // The ₹50 booking fee is paid upfront to Tap & Toggle, so the repair bill excludes it.
  void platformFeeAmount;
  const totalBill = Number(labor) + Number(parts) + Number(handling);

  // The repair bill is paid to the TECHNICIAN's own UPI ID, shown only on the technician's screen.
  const [payeeUpi, setPayeeUpi] = useState<string | null>(null);
  const [upiLoaded, setUpiLoaded] = useState(!isProMode);
  const [upiInput, setUpiInput] = useState("");
  const [upiSaving, setUpiSaving] = useState(false);
  const [upiError, setUpiError] = useState<string | null>(null);

  useEffect(() => {
    if (!isProMode) return;
    fetchProUpiIdAction().then((r) => {
      setPayeeUpi(r.upiId || null);
      setUpiLoaded(true);
    });
  }, [isProMode]);

  const handleSaveUpi = async () => {
    setUpiError(null);
    const id = upiInput.trim();
    if (!UPI_ID_PATTERN.test(id)) {
      setUpiError("Enter a valid UPI ID, like name@okhdfcbank.");
      return;
    }
    setUpiSaving(true);
    const res = await saveProUpiIdAction(id);
    setUpiSaving(false);
    if (res.success) setPayeeUpi(id);
    else setUpiError(res.error || "Could not save your UPI ID.");
  };

  const upiId = payeeUpi || "";
  const upiUri = payeeUpi
    ? buildUpiUri({
        upiId: payeeUpi,
        name: "Tap & Toggle technician",
        amount: totalBill,
        note: `TT ${societyName} ${flatNo} #${jobId.slice(0, 6)}`,
      })
    : "";
  const qrCodeUrl = upiUri ? upiQrImageUrl(upiUri, 220) : "";

  // SMS payment request message
  const smsPaymentText = `🧾 TAP & TOGGLE — SERVICE INVOICE
━━━━━━━━━━━━━━━━━━━━━━━━━━
Address: ${societyName} — Flat ${flatNo}
Service: ${service.toUpperCase()}
Ticket ID: #${jobId.slice(0, 8)}

BILL BREAKDOWN:
• Labor Charges: ₹${labor}
• Parts (at actual cost): ₹${parts}
• Procurement Handling: ₹${handling}
━━━━━━━━━━━━━━━━━━━━━━━━━━
REPAIR BILL: ₹${totalBill}

Please pay your technician directly at the doorstep via UPI (Google Pay / PhonePe / Paytm / BHIM) or cash.

Your 7-day workmanship warranty is activated upon settlement.`;

  const handleSendBillSms = async () => {
    setSmsSending(true);
    setSmsNotice(null);
    const res = await sendAdminSmsAction(customerPhone, smsPaymentText);
    setSmsNotice(res.success ? "Bill sent by SMS." : res.error || "Couldn't send SMS.");
    setSmsSending(false);
  };

  const handleCopyUpi = () => {
    navigator.clipboard.writeText(upiId);
    setCopiedUpi(true);
    setTimeout(() => setCopiedUpi(false), 2000);
  };

  const handleConfirmSettlement = async () => {
    setIsProcessing(true);
    setPaymentError(null);
    const res = await recordPayment({
      jobId,
      amount: totalBill,
      method: paymentMethod as PaymentMethod,
      upi_ref_no: upiRefNo,
      notes: `Doorstep settlement confirmed via ${paymentMethod} by ${isProMode ? "technician" : "operator"}`,
      estimate_amount: labor,
      parts_amount: parts,
      handling_fee: handling,
      platform_fee_amount: 0,
    });

    if (res.success && res.invoiceNo) {
      setSuccessInvoice(res.invoiceNo);
      if (onPaymentSuccess) {
        onPaymentSuccess(res.invoiceNo, {
          final_amount: totalBill,
          estimate_amount: labor,
          parts_amount: parts,
          handling_fee: handling,
        });
      }
    } else {
      setPaymentError(res.error || "Couldn't record payment. Please try again.");
    }
    setIsProcessing(false);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-brand-grey-900 border border-brand-grey-700 rounded-3xl max-w-lg w-full max-h-[92vh] overflow-y-auto shadow-2xl p-6 sm:p-7 space-y-6">
        {/* Header */}
        <div className="flex items-start justify-between pb-3 border-b border-brand-grey-800">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-emerald-950 text-emerald-300 border border-emerald-800">
                Doorstep Payment
              </span>
              <span className="text-xs text-brand-grey-400 font-mono">
                #{jobId.slice(0, 8)}
              </span>
            </div>
            <h3 className="text-lg font-black text-white mt-1">
              Direct UPI &amp; Cash Settlement
            </h3>
            <p className="text-xs text-brand-grey-400">
              {customerName} &bull; {societyName} (Flat {flatNo})
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-brand-grey-400 hover:text-white hover:bg-brand-grey-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Success View */}
        {successInvoice ? (
          <div className="text-center py-6 space-y-4 animate-in fade-in duration-300">
            <div className="w-16 h-16 rounded-2xl bg-emerald-600 text-white flex items-center justify-center mx-auto shadow-lg">
              <CheckCircle2 className="w-9 h-9" />
            </div>
            <h4 className="text-xl font-extrabold text-white">Payment Confirmed!</h4>
            <p className="text-xs text-emerald-300 font-mono">
              Invoice #{successInvoice} &bull; ₹{totalBill}
            </p>
            <div className="p-4 rounded-2xl bg-emerald-950/70 border border-emerald-800 text-xs text-emerald-200 text-left space-y-1">
              <p className="font-bold flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <span>7-Day Workmanship Warranty Activated</span>
              </p>
              <p className="text-[11px] text-emerald-300/80">
                Job marked as Paid in system. Customer receipt ready to share.
              </p>
            </div>
            <div className="pt-2 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={onClose}
                className="px-6 py-2.5 rounded-xl bg-brand-teal-600 hover:bg-brand-teal-500 text-white font-bold text-xs shadow transition"
              >
                Close Settlement
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Bill Breakdown Inputs */}
            <div className="bg-brand-grey-800/60 p-4 rounded-2xl border border-brand-grey-700/80 space-y-3">
              <span className="text-xs font-bold text-white block">
                Itemized Bill Calculation
              </span>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-[10px] text-brand-grey-400 block mb-1">
                    Labor (₹)
                  </label>
                  <input
                    type="number"
                    value={labor}
                    onChange={(e) => setLabor(Number(e.target.value))}
                    className="w-full px-3 py-1.5 rounded-lg bg-brand-grey-900 border border-brand-grey-700 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-brand-grey-400 block mb-1">
                    Parts (₹)
                  </label>
                  <input
                    type="number"
                    value={parts}
                    onChange={(e) => setParts(Number(e.target.value))}
                    className="w-full px-3 py-1.5 rounded-lg bg-brand-grey-900 border border-brand-grey-700 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-brand-grey-400 block mb-1">
                    Handling (₹)
                  </label>
                  <input
                    type="number"
                    value={handling}
                    onChange={(e) => setHandling(Number(e.target.value))}
                    className="w-full px-3 py-1.5 rounded-lg bg-brand-grey-900 border border-brand-grey-700 text-xs text-white"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-brand-grey-700 flex items-center justify-between text-xs">
                <span className="text-brand-grey-300 font-semibold">Repair bill:</span>
                <span className="text-lg font-black text-emerald-400">
                  ₹{totalBill}
                </span>
              </div>
            </div>

            {/* Technician's own UPI QR — never shown in the admin workspace */}
            {isProMode ? (
              !upiLoaded ? (
                <div className="rounded-2xl border border-brand-grey-700 bg-brand-grey-800/60 p-5 text-center text-xs text-brand-grey-400">
                  Loading your UPI details…
                </div>
              ) : payeeUpi ? (
                <div className="bg-white rounded-2xl p-5 text-center space-y-3 border border-brand-grey-300 text-brand-grey-900 shadow-sm">
                  <div className="flex items-center justify-center gap-1.5 text-xs font-bold text-brand-teal-900 uppercase tracking-wider">
                    <QrCode className="w-4 h-4 text-brand-teal-700" />
                    <span>Show this QR to the customer</span>
                  </div>
                  <div className="w-[180px] h-[180px] mx-auto bg-white p-2 rounded-xl border border-brand-grey-200 flex items-center justify-center">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={qrCodeUrl} alt="UPI QR code for the repair bill" className="w-full h-full object-contain" />
                  </div>
                  <div className="text-xs space-y-1">
                    <p className="font-extrabold text-brand-grey-950 text-sm">Amount: ₹{totalBill}</p>
                    <div className="flex items-center justify-center gap-1.5 text-[11px] text-brand-grey-600">
                      <span className="font-mono">{upiId}</span>
                      <button type="button" onClick={handleCopyUpi} className="p-1 rounded hover:bg-brand-grey-100 text-brand-teal-700" title="Copy UPI ID">
                        {copiedUpi ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    <p className="text-[10px] text-brand-grey-500 pt-1">Money goes straight to your account. Works with GPay, PhonePe, Paytm and BHIM.</p>
                  </div>
                  <div className="pt-1 sm:hidden">
                    <a href={upiUri} className="w-full py-2 px-3 rounded-xl bg-brand-teal-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow">
                      <Smartphone className="w-3.5 h-3.5" />
                      <span>Open in UPI App</span>
                    </a>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-2">
                  <p className="text-xs font-bold text-amber-200">Add your UPI ID to show a payment QR</p>
                  <p className="text-[11px] text-amber-100/80">Customers will pay the repair bill straight into this account.</p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={upiInput}
                      onChange={(e) => setUpiInput(e.target.value)}
                      placeholder="yourname@okhdfcbank"
                      autoCapitalize="none"
                      className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-brand-grey-900 border border-brand-grey-700 text-xs text-white"
                    />
                    <button type="button" onClick={handleSaveUpi} disabled={upiSaving} className="px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-brand-grey-950 text-xs font-bold disabled:opacity-60">
                      {upiSaving ? "Saving…" : "Save"}
                    </button>
                  </div>
                  {upiError && <p className="text-[11px] text-rose-300">{upiError}</p>}
                </div>
              )
            ) : (
              <p className="rounded-2xl border border-brand-grey-700 bg-brand-grey-800/60 px-4 py-3 text-[11px] text-brand-grey-300 leading-relaxed">
                The customer pays the repair bill directly to the technician (the QR appears on the technician&apos;s screen).
                Use this only to <strong>record a payment that was already received</strong>.
              </p>
            )}

            {/* SMS Payment Request (admin workspace only) */}
            {!isProMode && (
              <>
                {smsNotice && (
                  <p className="rounded-xl bg-brand-grey-800 border border-brand-grey-700 px-3 py-2 text-[11px] font-semibold text-brand-grey-200">
                    {smsNotice}
                  </p>
                )}
                <button
                  type="button"
                  onClick={handleSendBillSms}
                  disabled={smsSending}
                  className="w-full py-2.5 px-4 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 font-bold text-xs transition flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <MessageSquare className="w-4 h-4 text-emerald-400" />
                  <span>{smsSending ? "Sending SMS..." : "Send bill by SMS"}</span>
                </button>
              </>
            )}

            {/* Operator Settlement Confirmation */}
            <div className="pt-2 border-t border-brand-grey-800 space-y-3">
              <span className="text-xs font-bold text-white block">
                {isProMode ? "After the customer has paid: how did they pay?" : "Record how the customer paid"}
              </span>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPaymentMethod("UPI")}
                  className={`py-2 px-3 rounded-xl text-xs font-bold border transition flex items-center justify-center gap-1.5 ${
                    paymentMethod === "UPI"
                      ? "bg-brand-teal-600 text-white border-brand-teal-500"
                      : "bg-brand-grey-800 text-brand-grey-400 border-brand-grey-700 hover:text-white"
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>UPI</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethod("Cash")}
                  className={`py-2 px-3 rounded-xl text-xs font-bold border transition flex items-center justify-center gap-1.5 ${
                    paymentMethod === "Cash"
                      ? "bg-emerald-600 text-white border-emerald-500"
                      : "bg-brand-grey-800 text-brand-grey-400 border-brand-grey-700 hover:text-white"
                  }`}
                >
                  <Banknote className="w-3.5 h-3.5" />
                  <span>Cash</span>
                </button>
              </div>

              {paymentMethod === "UPI" && (
                <div>
                  <label className="text-[10px] text-brand-grey-400 block mb-1">
                    UPI reference / UTR (optional)
                  </label>
                  <input
                    type="text"
                    value={upiRefNo}
                    onChange={(e) => setUpiRefNo(e.target.value)}
                    placeholder="e.g. 428190123849"
                    className="w-full px-3 py-1.5 rounded-lg bg-brand-grey-800 border border-brand-grey-700 text-xs text-white"
                  />
                </div>
              )}

              {paymentError && (
                <p className="rounded-xl bg-rose-950/60 border border-rose-500/40 px-3 py-2 text-[11px] font-semibold text-rose-200">
                  {paymentError}
                </p>
              )}

              <button
                type="button"
                onClick={handleConfirmSettlement}
                disabled={isProcessing || totalBill <= 0}
                className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs shadow-lg transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {isProcessing ? (
                  <span>Recording Settlement...</span>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Yes, I received ₹{totalBill} — mark as paid</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
