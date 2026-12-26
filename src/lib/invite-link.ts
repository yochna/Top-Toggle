import { publicEnv } from "@/lib/env";

/** The personal link for a Pro a society added. */
export const inviteLink = (token: string) => `${publicEnv.appUrl()}/pro/join?invite=${token}`;
export const inviteText = (name: string, society: string, link: string) =>
  `Hi ${name}, ${society} wants to add you as a Pro on Tap & Toggle. Open this link, create your account and add a photo ID: ${link}`;
