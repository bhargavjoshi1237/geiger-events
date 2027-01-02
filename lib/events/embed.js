// The event widget other websites show: a small page of its own inside a frame. Pure.

import { isGatedTicket } from "./access_codes.js";
import { currentPrice } from "./dynamic_pricing.js";
import { earlybirdPrice } from "./earlybird.js";
import { eventMoney } from "./money.js";
import { localizeEvent, pageText } from "./page_text.js";
import { CLOSED_LABELS, rsvpClosed, rsvpSettings, takesRsvp } from "./rsvp/rules.js";
import { closedLabel, salesClosed } from "./sale_checks.js";
import { eventWhen } from "./when.js";

const THEMES = {
  dark: { bg: "#171717", text: "#ffffff", sub: "#a3a3a3", line: "#2a2a2a", button: "#ffffff", label: "#171717" },
  light: { bg: "#ffffff", text: "#171717", sub: "#525252", line: "#e5e5e5", button: "#171717", label: "#ffffff" },
};

export const EMBED_DEFAULTS = { type: "card", theme: "light" };

// The saved look, with anything unknown put back to a real one. The page's own `data-` choices win over it.
export function embedLook(event, asked = {}) {
  const saved = event?.embed && typeof event.embed === "object" ? event.embed : {};
  const pick = (key, allowed) => [asked[key], saved[key], EMBED_DEFAULTS[key]].find((v) => allowed.includes(v));
  return { type: pick("type", ["button", "card"]), theme: pick("theme", ["dark", "light"]) };
}

const escapeHtml = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

// What the button says, and the lowest price anyone can pay right now.
export function embedOffer(event, now = new Date()) {
  const rsvp = takesRsvp(event);
  const shut = rsvpClosed(event, now);
  if (["early", "late"].includes(shut) || (rsvp && shut)) return { label: CLOSED_LABELS[shut], price: "", closed: true };
  if (salesClosed(event)) return { label: closedLabel(event), price: "", closed: true };
  if (rsvp) {
    const full = event.placesLeft === 0;
    if (full && rsvpSettings(event).waitlist === false) return { label: "Fully booked", price: "", closed: true };
    return { label: full ? "Join The Waitlist" : "RSVP", price: "Free", closed: false };
  }
  const room = Number(event.capacity) > 0 ? Number(event.capacity) + Math.max(0, Number(event.capacityBuffer) || 0) - (Number(event.sold) || 0) : Infinity;
  if (room <= 0) return { label: "Sold out", price: "", closed: true };
  const open = (Array.isArray(event.tickets) ? event.tickets : []).filter((t) => (t.rules?.visibility || "public") === "public" && !isGatedTicket(event, t.id));
  const prices = open.map((t) => earlybirdPrice(event, currentPrice(event, t, now), now));
  const lowest = prices.length ? Math.min(...prices) : null;
  const money = lowest === null ? "" : lowest === 0 ? "Free" : eventMoney(event)(lowest);
  const from = prices.length > 1 && Math.max(...prices) !== lowest;
  return { label: "Get Tickets", price: from && lowest > 0 ? "From {price}" : money, amount: money, closed: false };
}

const cover = (event) => (/^https:\/\//i.test(String(event.coverUrl || "")) ? event.coverUrl : "");

// The whole page inside the frame. `url` is where the button goes.
export function embedDocument(source, { type, theme, url, locale = "", now = new Date() }) {
  const event = localizeEvent(source, locale);
  const t = THEMES[theme] || THEMES.light;
  const language = event.locale || "en-GB";
  const offer = event.locked ? { label: "View Event", price: "", closed: false } : embedOffer(event, now);
  const say = (text, vars) => escapeHtml(pageText(event, text, vars));
  const link = `href="${escapeHtml(url)}" target="_blank" rel="noopener"`;
  const name = event.locked ? "Private event" : event.name || "Event";
  const when = event.locked ? "" : eventWhen(event, { locale: language === "en-GB" ? "en-US" : language }).line;
  const where = event.locked ? "" : event.type === "Online" ? pageText(event, "Online") : [event.venue, event.city].filter(Boolean).join(", ");
  const price = offer.price ? say(offer.price, { price: offer.amount }) : "";
  const body = type === "button"
    ? `<a class="button" ${link} aria-label="${say(offer.label)}: ${escapeHtml(name)}">${say(offer.label)}</a>`
    : `<article class="card">${cover(event) ? `<img src="${escapeHtml(cover(event))}" alt="">` : ""}<div class="body"><h1>${escapeHtml(name)}</h1>${[when, where].filter(Boolean).map((line) => `<p>${escapeHtml(line)}</p>`).join("")}<div class="foot"><span>${price}</span><a class="button" ${link}>${say(offer.label)}</a></div></div></article>`;
  return `<!DOCTYPE html>
<html lang="${escapeHtml(language.slice(0, 2))}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(name)}</title>
<style>
html{color-scheme:light;background:transparent}
body{margin:0;padding:3px;background:transparent;font:14px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;display:flex;align-items:flex-start}
.card{box-sizing:border-box;width:100%;max-width:360px;overflow:hidden;border:1px solid ${t.line};border-radius:12px;background:${t.bg};color:${t.text}}
.card img{display:block;width:100%;aspect-ratio:1.91/1;object-fit:cover}
.body{padding:16px}
h1{margin:0 0 6px;font-size:16px;line-height:1.35;font-weight:600;overflow-wrap:anywhere}
p{margin:0;font-size:13px;color:${t.sub};overflow-wrap:anywhere}
.foot{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;margin-top:16px;font-weight:600}
.button{display:inline-block;padding:9px 16px;border-radius:8px;background:${t.button};color:${t.label};font-weight:600;text-decoration:none;white-space:nowrap}
body>.button{background:${t.bg};color:${t.text};border:1px solid ${t.line}}
.button:hover{opacity:.88}
.button:focus-visible{outline:2px solid ${t.sub};outline-offset:1px}
</style></head><body>${body}
<script>(function(){function size(){var r=document.body.firstElementChild.getBoundingClientRect();parent.postMessage({geigerEmbed:true,width:Math.ceil(r.width)+6,height:Math.ceil(r.height)+6},"*")}addEventListener("load",size);addEventListener("resize",size);size()})()</script>
</body></html>`;
}

// What the organizer pastes. The link inside is what visitors get when scripts are off.
export function embedSnippet({ id, name, url, scriptUrl }) {
  return `<div data-geiger-event="${escapeHtml(id)}"><a href="${escapeHtml(url)}">${escapeHtml(name || "Our event")}</a></div>
<script async src="${escapeHtml(scriptUrl)}"></script>`;
}

// The script behind it: swaps each marked element for a frame and keeps the frame as tall as what's in it.
export const embedScript = (base) => `(function(){
var me=document.currentScript,base=me&&me.src?me.src.replace(/\\/embed\\.js.*$/,""):${JSON.stringify(base)},origin=new URL(base).origin;
var frames=window.__geigerEmbeds;
if(!frames){frames=window.__geigerEmbeds=[];addEventListener("message",function(e){if(e.origin!==origin||!e.data||e.data.geigerEmbed!==true)return;frames.forEach(function(f){if(f.contentWindow!==e.source)return;var h=Number(e.data.height),w=Number(e.data.width);if(h>0&&h<2000)f.style.height=h+"px";if(f.getAttribute("data-fit")==="button"&&w>0&&w<1000)f.style.width=w+"px"})})}
function show(el){var id=el.getAttribute("data-geiger-event");if(!id||el.getAttribute("data-geiger-ready"))return;el.setAttribute("data-geiger-ready","1");
var q=[];["type","theme","lang"].forEach(function(k){var v=el.getAttribute("data-"+k);if(v)q.push(k+"="+encodeURIComponent(v))});
var f=document.createElement("iframe");f.src=base+"/"+encodeURIComponent(id)+"/embed"+(q.length?"?"+q.join("&"):"");f.title=(el.textContent||"").trim()||"Event";f.loading="lazy";
f.style.cssText="display:block;border:0;width:100%;max-width:366px;height:"+(el.getAttribute("data-type")==="button"?"48px":"180px")+";color-scheme:light;background:transparent";
if(el.getAttribute("data-type")==="button")f.setAttribute("data-fit","button");
frames.push(f);el.textContent="";el.appendChild(f)}
function all(){Array.prototype.forEach.call(document.querySelectorAll("[data-geiger-event]"),show)}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",all);all()})();
`;
