import { z } from "zod";

export const buildingSchema = z.object({
  name: z.string().trim().min(1, "Enter a name, e.g. Tower A").max(60),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .max(6)
    .regex(/^[A-Z0-9]*$/, "Letters and digits only")
    .nullish()
    .transform((v) => v || null),
});

export const apartmentSchema = z.object({
  number: z.string().trim().min(1, "Enter the flat number").max(20),
  floorLevel: z.coerce.number().int().min(-5).max(200).nullish(),
});

export const generateApartmentsSchema = z
  .object({
    floorFrom: z.coerce.number().int().min(-5).max(200),
    floorTo: z.coerce.number().int().min(-5).max(200),
    unitsPerFloor: z.coerce.number().int().min(1).max(40),
    pattern: z
      .string()
      .trim()
      .min(1)
      .max(30)
      .refine((p) => p.includes("{U}") || p.includes("{u}"), "Pattern must include {U} or {u}"),
  })
  .refine((v) => v.floorTo >= v.floorFrom, { message: "Last floor must be at or above the first", path: ["floorTo"] })
  .refine((v) => (v.floorTo - v.floorFrom + 1) * v.unitsPerFloor <= 2000, { message: "That's more than 2,000 flats — split it up", path: ["unitsPerFloor"] });

export function floorLabel(level: number) {
  if (level === 0) return "Ground floor";
  if (level < 0) return `Basement ${-level}`;
  const s = ["th", "st", "nd", "rd"];
  const v = level % 100;
  return `${level}${s[(v - 20) % 10] || s[v] || s[0]} floor`;
}

/** {T} tower code, {F} floor, {U} unit (2 digits), {u} unit. */
export function apartmentNumber(pattern: string, tower: string, floor: number, unit: number) {
  return pattern
    .replaceAll("{T}", tower)
    .replaceAll("{F}", floor === 0 ? "G" : String(floor))
    .replaceAll("{U}", String(unit).padStart(2, "0"))
    .replaceAll("{u}", String(unit));
}
