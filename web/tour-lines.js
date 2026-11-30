// The guided demo's narration (?tour=1): the approved English voice-over, one entry per line, in order. The text must match
// factory/video-script-final.md word for word (web/test-tour-lines.mjs checks it). Presenter-only: never translated.
export const LINES = [
  { id: "1", name: "Opening", text: "Are you a freelancer, a creator or a one-person business? Do you want your work and money organized — without handing your private documents to everyone who asks? Then get Quiet Proof." },
  { id: "2a", name: "Areas · Work", text: "Quiet Proof is where you organize your work: your documents, your clients, invoices and hours — and it even sorts your client emails, checks contracts and flags risky job posts." },
  { id: "2b", name: "Areas · Prove", text: "It's where you prove your income — to landlords, banks or embassies — and prove your portfolio, without oversharing your clients' details." },
  { id: "2c", name: "Areas · Money", text: "It's where you organize your money: what's safe to spend, your quarterly taxes, late invoices — and, before you file, a private review with your own accountant. Soon, an accountant hub to find accredited ones." },
  { id: "2d", name: "Areas · News", text: "And it keeps you up to date with news from your industry, from the sources you trust." },
  { id: "3", name: "Private and hybrid", text: "Most of Quiet Proof is plain code — no AI at all. When AI is needed, Gemini Nano runs right here in Chrome, through Firebase AI Logic. Almost every AI call stays on this computer — and you see exactly what is shared, and when. The app is available in four languages." },
  { id: "bridge", name: "Bridge", text: "Let's try some of its features." },
  { id: "4", name: "Documents and reconciliation", text: "Ana is a fictional designer. A year of statements and eighteen invoices — read on the device. Code adds up every statement and matches each deposit to its invoice. When names differ, Nano answers one narrow question: same payer, or not?" },
  { id: "5", name: "Passport", text: "Ana shares claims, not statements. Why trust her passport? Only deposits backed by bank statements that add up are counted — nothing she reports herself — and it's signed on her device, so it can't be changed. The landlord sees exactly what she chose, and how strong each proof is." },
  { id: "6", name: "Phone and language", text: "A paper receipt? Her phone locks the photo with a key only in this code. And the app speaks her language." },
  { id: "7", name: "Why trust + close", text: "Why trust Quiet Proof? It works offline, never asks for your bank password, keeps your documents on your computer, shares only what you choose and shows every AI call in a privacy log. Its code is open, and a passkey can lock your documents. Quiet Proof: prove your income and portfolio. Organize your work and money. Keep it private." },
];

/** Where `phrase` starts in a line, as a fraction of its length (0–1): actions are timed to the words they illustrate. */
export function fracOf(text, phrase) {
  const i = text.indexOf(phrase);
  return i < 0 ? 0 : i / text.length;
}

/** Spoken length of a line (ms) when no clip says better: a calm narrator, about 15 characters a second. */
export const estimate = (text) => Math.max(1500, text.length * 65);
