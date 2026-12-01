import { withDashboardAccess } from "@/src/lib/serverAdminAuth";
import { CAF_SECTION_ID } from "@/src/lib/reservationQuote";
import { escapeEmailHtml, renderReservationEmailContent } from "@/src/lib/reservationEmailContent";
import { prepareReservationMail, sendReservationMail } from "@/src/lib/reservationMailHistory";
import fs from "fs/promises";
import path from "path";
import nodemailer from "nodemailer";

async function handlePOST(request, _context, actor) {
  try {
    const { reservationId, requestId, template, to, subject, body, bodyHtml, attachment, includeDecharge, includeCaf, pricingVersion } = await request.json();

    if (!/^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$/.test(to || "") || typeof subject !== "string" || !subject.trim() || (!body && !bodyHtml)) {
      return new Response(
        JSON.stringify({ error: "Champs manquants : to, subject, body ou bodyHtml requis" }),
        { status: 400 },
      );
    }

    const attachments = [];
    if (attachment?.contentBase64) {
      const content = Buffer.from(attachment.contentBase64, "base64");
      if (content.length > 8 * 1024 * 1024) {
        return new Response(JSON.stringify({ error: "Pièce jointe trop volumineuse (8 Mo maximum)" }), { status: 413 });
      }
      attachments.push({
        filename: String(attachment.filename || "document.pdf").replace(/[^\w.\-À-ÿ]/g, "-"),
        content,
        contentType: attachment.contentType || "application/pdf",
      });
    }

    if (includeDecharge) {
      const dechargePath = path.join(process.cwd(), "public", "documents", "decharge-responsabilite-colocrew.pdf");
      const content = await fs.readFile(dechargePath);
      attachments.push({
        filename: "Décharge de responsabilité ColoCrew.pdf",
        content,
        contentType: "application/pdf",
      });
    }

    const transporter = nodemailer.createTransport({
      host: "smtp-relay.sendinblue.com",
      port: 587,
      secure: false,
      auth: {
        user: process.env.NEXT_USER_MAIL,
        pass: process.env.NEXT_USER_PASSWORD,
      },
    });

    const portalUrl = includeCaf === true ? new URL("/reservation/", process.env.NEXT_PUBLIC_APP_URL || "https://www.colocrew.com") : null;
    const message = { body, bodyHtml, includeCaf: Boolean(portalUrl) };
    const renderBody = (cafUrl) => `
<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;max-width:620px;margin:auto;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.08);">
  <div style="background:#B8336A;padding:24px 32px;text-align:center;">
    <p style="color:rgba(255,255,255,0.7);font-size:11px;font-weight:700;letter-spacing:0.2em;text-transform:uppercase;margin:0 0 6px;">ColoCrew</p>
    <h1 style="color:#fff;margin:0;font-size:20px;font-weight:800;">${escapeEmailHtml(subject)}</h1>
  </div>
  <div style="padding:28px 32px;">
    ${renderReservationEmailContent({ ...message, cafUrl })}
  </div>
  <div style="border-top:1px solid #f0e8f5;padding:20px 32px;text-align:center;background:#fdf8fc;">
    <p style="margin:0;font-size:13px;color:#b0a0be;">À très bientôt,</p>
    <p style="margin:4px 0 0;font-size:15px;font-weight:800;color:#B8336A;">L'équipe ColoCrew</p>
  </div>
</div>`;

    const mailAttachments = attachments.length ? attachments : undefined;
    const historyHtml = renderBody();

    const operation = await prepareReservationMail({
      reservationId, requestId, actor, to, subject, html: historyHtml, pricingVersion, includeCaf: Boolean(portalUrl), template: String(template || "").slice(0, 120),
      attachments: attachments.map(({ filename }) => filename),
    });
    const cafUrl = operation.cafReservationToken
      ? new URL(encodeURIComponent(operation.cafReservationToken) + "#" + CAF_SECTION_ID, portalUrl).href
      : null;
    const htmlBody = cafUrl ? renderBody(cafUrl) : historyHtml;
    const mail = {
      from: `"ColoCrew" <contact@colocrew.com>`,
      to, subject, html: htmlBody, replyTo: "contact@colocrew.com", attachments: mailAttachments,
    };
    return await sendReservationMail(operation, () => transporter.sendMail(mail), () => transporter.sendMail({
      ...mail,
      to: "contact@colocrew.com",
      html: historyHtml,
      subject: `[COPIE ADMIN] ${subject} → ${to}`,
    }));
  } catch (error) {
    if (!error.status || error.status >= 500) console.error("Erreur envoi email dashboard:", error);
    return Response.json({ error: error.status ? error.message : "Erreur lors de l’envoi" }, { status: error.status || 500 });
  }
}

export const POST = withDashboardAccess(["reservations"], handlePOST);
