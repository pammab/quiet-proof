// Checks for reading .eml files (node web/triage/test-eml.mjs).
import assert from "node:assert/strict";
import { readEml, decodeWords, withoutQuotes, senderName } from "./eml.js";
import { splitMessages, codeLabel } from "./triage.js";

const enc = (s) => new TextEncoder().encode(s.replace(/\n/g, "\r\n"));
// 1) plain text, UTF-8 8bit, a quoted reply below
const a = readEml(enc(`From: "Sam Patel" <sam@example.com>
To: ana@example.com
Subject: Invoice INV-1057
Date: Mon, 23 Nov 2026 10:00:00 +0000
Content-Type: text/plain; charset=utf-8
Content-Transfer-Encoding: 8bit

Hi Ana, the payment for invoice INV-1057 was sent this morning. Café ☕

On Fri, Nov 20, 2026 at 9:00 AM Ana Reyes <ana@example.com> wrote:
> Here is my invoice.
`));
assert.ok(a.ok); assert.equal(a.message.subject, "Invoice INV-1057"); assert.equal(a.message.from, "Sam Patel");
assert.ok(a.message.text.includes("Café ☕"), "UTF-8 kept"); assert.ok(!a.message.text.includes("Here is my invoice"), "quoted reply left out");
assert.ok(!a.message.text.includes("sam@example.com"), "the sender's address is not kept");
assert.equal(codeLabel(a.message.text)?.label, "payment");
// 2) multipart/alternative with quoted-printable plain part and an html part; encoded subject
const b = readEml(enc(`From: =?UTF-8?B?Sm/Do28gU2lsdmE=?= <joao@example.com>
Subject: =?utf-8?Q?Pedido_de_altera=C3=A7=C3=A3o?=
MIME-Version: 1.0
Content-Type: multipart/alternative; boundary="b1"

--b1
Content-Type: text/plain; charset="utf-8"
Content-Transfer-Encoding: quoted-printable

Could you add a fifth label for our new tea? Obrigado =E2=80=94 Jo=C3=A3o
--b1
Content-Type: text/html; charset="utf-8"

<p>Could you add a fifth label?</p>
--b1--
`));
assert.ok(b.ok); assert.equal(b.message.subject, "Pedido de alteração"); assert.equal(b.message.from, "João Silva");
assert.match(b.message.text, /Obrigado — João/); assert.equal(codeLabel(b.message.text)?.label, "change");
// 3) html only, base64; an attachment is ignored
const html = Buffer.from("<html><body><p>Are you available for a new project in March?</p><script>x()</script></body></html>").toString("base64");
const c = readEml(enc(`From: Lead <lead@example.com>
Subject: New project
Content-Type: multipart/mixed; boundary=zz

--zz
Content-Type: text/html; charset=utf-8
Content-Transfer-Encoding: base64

${html}
--zz
Content-Type: application/pdf; name=brief.pdf
Content-Disposition: attachment; filename=brief.pdf
Content-Transfer-Encoding: base64

JVBERi0xLjQK
--zz--
`));
assert.ok(c.ok); assert.match(c.message.text, /available for a new project/); assert.ok(!c.message.text.includes("x()"));
assert.equal(codeLabel(c.message.text)?.label, "lead");
// 4) not an email / too large
assert.equal(readEml(enc("just some text")).ok, false);
assert.equal(readEml(new Uint8Array(2_000_001)).ok, false);
// helpers
assert.equal(decodeWords("=?UTF-8?Q?a?= =?UTF-8?Q?b?="), "ab");
assert.equal(senderName("sam@example.com"), ""); assert.equal(senderName("Sam <s@x.com>"), "Sam");
assert.equal(withoutQuotes("Thanks!\n\n-----Original Message-----\nFrom: x\nold"), "Thanks!");
// several files become messages the triage can split
const joined = [a, b, c].map((r) => r.message.text).join("\n---\n");
assert.equal(splitMessages(joined).messages.length, 3);
// edge cases
const one = (raw) => readEml(typeof raw === "string" ? enc(raw) : raw);
const list = one(`From: Ana <a@x.com>
Subject: Notes
Content-Type: text/plain; charset=utf-8

First point
---
Second point

   


Third point
`);
assert.equal(splitMessages(list.message.text).messages.length, 1, "one email stays one message");
const outlook = one(`From: X <x@y.com>
Subject: Hi
Content-Type: text/html; charset=utf-8

<div>Could you add a page?</div><div>&nbsp;</div><div>&nbsp;</div><div>&nbsp;</div><div>Thanks &#8212; it&#x2019;s great</div>`);
assert.equal(splitMessages(outlook.message.text).messages.length, 1); assert.match(outlook.message.text, /Thanks — it’s great/);
assert.equal(one(`From: "sam@x.com" <sam@x.com>
Subject: Hi

Call me at sam@x.com please, thanks a lot.`).message.text.includes("sam@x.com"), false, "no address anywhere");
const cp = Buffer.from("From: Shop <s@x.com>\r\nSubject: Price\r\nContent-Type: text/plain; charset=windows-1252\r\nContent-Transfer-Encoding: 8bit\r\n\r\nIt costs 30 \x80 \x96 \x93ok\x94\r\n", "latin1");
assert.match(one(new Uint8Array(cp)).message.text, /30 € – “ok”/, "8bit body decoded with its charset");
const raw8 = Buffer.from("From: José Núñez <j@x.com>\nSubject: Olá\n\nHello there friend.", "utf8");
const r8 = one(new Uint8Array(raw8)); assert.equal(r8.message.from, "José Núñez"); assert.equal(r8.message.subject, "Olá");
assert.equal(withoutQuotes("Thanks!\nOn Fri, Nov 20, 2026 at 9:00 AM Ana Reyes <a@x.com>\nwrote:\nold"), "Thanks!");
assert.equal(withoutQuotes("Danke!\nAm 20.11.2026 um 09:00 schrieb Ana:\nalt"), "Danke!");
assert.equal(withoutQuotes("Merci\nLe 20 nov. 2026, Ana a écrit :\nvieux"), "Merci");
assert.equal(withoutQuotes("Ok\n\nFrom: Ana Reyes\nSent: Friday\nSubject: x\nold"), "Ok");
assert.equal(withoutQuotes("Sure\n________________________________\nold stuff"), "Sure");
const inline = one(`From: A <a@x.com>
Subject: S
Content-Type: multipart/mixed; boundary=q

--q
Content-Type: text/plain; name=notes.txt
Content-Disposition: inline; filename=notes.txt

ATTACHMENT TEXT
--q
Content-Type: text/html

<p>The real message body here.</p>
--q--
`);
assert.match(inline.message.text, /real message body/); assert.ok(!inline.message.text.includes("ATTACHMENT"));
const fwd = one(`From: A <a@x.com>
Subject: Fwd: job

FYI see below

---------- Forwarded message ---------
From: Client <c@x.com>
Date: Mon
Subject: job
To: A

Could you add a fifth label for our tea?
`);
assert.match(fwd.message.text, /fifth label/, "a forwarded client's message is kept");
assert.ok(one(`From: A <a@x.com>\nSubject: S\nContent-Type: text/html\n\n<p>Bad &#1114112; entity &eacute;t&eacute; &rsquo;ok&rsquo;</p>`).message.text.includes("été ’ok’"), "bad entities never throw");
assert.match(one(new Uint8Array(Buffer.from("From: A <a@x.com>\nSubject: S\nContent-Type: text/plain; charset=us-ascii\n\nCafé ok", "utf8"))).message.text, /Café ok/, "UTF-8 labelled us-ascii");
assert.match(one(new Uint8Array(Buffer.from("From: A <a@x.com>\nSubject: S\n\nCaf\xe9 ok", "latin1"))).message.text, /Café ok/, "Latin-1 with no charset");
console.log("eml checks passed");
