/**
 * What the help chat may know about the screen the customer is on. The page
 * publishes it, the chat sends it with a question, and the server checks it.
 * No names, phone numbers, addresses, codes or payment numbers belong here.
 */
import { z } from "zod";

const short = z.string().trim().max(120);
export const helpContextSchema = z.discriminatedUnion("screen", [
  z.object({
    screen: z.literal("booking"),
    step: z.enum(["service", "issue", "where", "when", "review"]),
    service: short.nullish(),
    issue: short.nullish(),
    description: z.string().trim().max(500).nullish(),
    photos: z.number().int().min(0).max(10),
    urgent: z.boolean(),
    urgentAvailable: z.boolean(),
    /** Day and time in words, e.g. "Mon 5 Jan, 2 pm to 3 pm". */
    when: short.nullish(),
    /** What still stops the customer from continuing, as shown on screen. */
    missing: z.array(short).max(6),
  }),
  // Only which booking is open. The server looks up the rest for its owner.
  z.object({ screen: z.literal("job"), bookingId: z.guid() }),
]);
export type HelpContext = z.infer<typeof helpContextSchema>;
export type BookingContext = Extract<HelpContext, { screen: "booking" }>;

let current: HelpContext | null = null;
/** Called by the page that owns the screen; null when it goes away. */
export const setHelpContext = (c: HelpContext | null) => { current = c; };
export const getHelpContext = () => current;
