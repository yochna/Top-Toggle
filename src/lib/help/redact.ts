/**
 * Takes out what could identify someone before a question goes to a free AI
 * service, whose provider may read it and train on it. Names and addresses can't
 * be spotted reliably, so the chat also asks people not to type them.
 */
export function redact(text: string): string {
  return text
    .replace(/\bTT-\d+-\d+\b/gi, "[booking]")
    .replace(/https?:\/\/\S+/gi, "[link]")
    .replace(/[^\s@]+@[^\s@]+/g, "[contact]")
    // Phone numbers, codes, pincodes and card numbers in any script. Prices stay.
    .replace(/(₹\s?|\brs\.?\s?)?\+?\p{Nd}(?:[\s().,-]{0,2}\p{Nd}){3,}/giu, (all, price) => (price && all.replace(/\P{Nd}/gu, "").length <= 6 ? all : "[number]"));
}
