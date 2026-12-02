"use client";

import * as React from "react";
import Image from "next/image";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import { cn } from "@/lib/utils";

gsap.registerPlugin(useGSAP, ScrollTrigger);

/**
 * The hero's picture: the oobee bets app itself, on a desktop and an iPhone.
 * Real screenshots of the real board, filled with a sample slate by
 * scripts/app-preview.mjs (run it again whenever the board changes).
 *
 * Both devices are built in CSS 3D (a MacBook Pro and an iPhone 15 Pro, in
 * their real proportions) and turned the same way, toward the headline, so
 * they read as one set. The laptop runs past the right edge of the page on
 * purpose; the hero section clips the overflow, so nothing scrolls sideways.
 * On a phone-sized page the iPhone leads, large and in front; from sm up the
 * laptop takes the lead and the phone stands at its lower-left corner.
 *
 * Motion is one small thing: as the hero scrolls away the phone rises a little
 * faster than the window, which is what gives the pair its depth.
 */
export function AppShowcase() {
  const root = React.useRef<HTMLElement>(null);

  useGSAP(
    () => {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const st = { trigger: root.current, start: "top 60%", end: "bottom top", scrub: 0.6 };
      gsap.to("[data-phone]", { y: -56, ease: "none", scrollTrigger: st });
      gsap.to("[data-window]", { y: 18, ease: "none", scrollTrigger: st });
    },
    { scope: root },
  );

  return (
    <figure ref={root} className="relative">
      <div className="relative pb-48 pt-4 sm:pb-8 sm:pt-0">
        {/* Desktop: a MacBook, wider than its column. Scroll motion on the
            outer element, the entrance on the inner one: a CSS animation with
            fill-mode `both` holds its last transform and would override
            GSAP's on the same element. */}
        <div data-window="" className="relative ml-[-8%] w-[100%] sm:ml-0 sm:w-[94%] lg:w-[98%]">
          <div className="animate-rise" style={{ animationDelay: "160ms" }}>
            <Macbook
              src="/launch/app-desktop.png"
              alt="The oobee bets picks board on a laptop: today's NFL game bets, each with its line, price, confidence, expected value, stake and the model's reasoning."
            />
          </div>
        </div>

        {/* Phone: large and in front on a phone-sized page; at the laptop's
            lower-right corner from sm up, turned mirror to the laptop so the
            two face each other. */}
        <div data-phone="" className="absolute bottom-0 right-[1%] w-[54%] sm:right-0 sm:w-[27%] lg:right-0 lg:w-[27%] xl:right-[-4%]">
          <div className="animate-rise" style={{ animationDelay: "280ms" }}>
            <Iphone
              src="/launch/app-phone.png"
              alt="The player props board on a phone: today's NFL props with the same price, confidence and stake."
            />
          </div>
        </div>
      </div>

    </figure>
  );
}

/* ------------------------------------------------------------- the iPhone */

/**
 * An iPhone 15 Pro in CSS 3D, sized entirely in container units (cqw) of its
 * own wrapper, so every proportion holds at any width: 71.5 × 149.6 mm body,
 * a titanium band, a thin black bezel, the screen's corner radius, the
 * Dynamic Island and the status bar all as fractions of the phone's width.
 *
 * Thickness is a stack of titanium layers behind the face. Turned in 3D, the
 * stack shows as the phone's edge, corners and all, which a single flat card
 * can never do. The side buttons sit halfway down the stack.
 *
 * The screenshot fills the screen below the 54pt status bar, which is drawn
 * here: the app was photographed at 393 × 798 for exactly this.
 */
const BODY_RATIO = 149.6 / 71.5;
const LAYERS = 9;
const DEPTH = 8.5; // cqw, front face to back plate

function Iphone({ src, alt }: { src: string; alt: string }) {
  return (
    // The size container sits outside the 3D: containment on a preserve-3d
    // element can flatten it in some engines.
    <div className="relative [container-type:inline-size] [perspective:1800px]">
      {/* Ground shadow, flat under the turned phone. */}
      <div
        aria-hidden="true"
        className="absolute inset-x-[6%] bottom-[-5%] h-[9%] rounded-[50%] bg-black/80 blur-xl"
      />

      <div
        className="relative [transform-style:preserve-3d] [transform:rotateX(10deg)_rotateY(-24deg)_rotateZ(5deg)]"
        style={{ aspectRatio: `1 / ${BODY_RATIO}` }}
      >
        {/* Thickness: titanium layers stepping back, the last one the back plate. */}
        {Array.from({ length: LAYERS }, (_, i) => {
          const z = -((i + 1) * DEPTH) / LAYERS;
          const back = i === LAYERS - 1;
          return (
            <div
              key={i}
              aria-hidden="true"
              className={cn(
                "absolute inset-0 rounded-[16.5cqw]",
                back
                  ? "bg-[#121314] shadow-[0_0_0_0.35cqw_#3d3f42]"
                  : "bg-[linear-gradient(135deg,#8a8d91_0%,#3c3e41_22%,#6f7276_48%,#2a2b2e_70%,#7c7f83_100%)]",
              )}
              style={{ transform: `translateZ(${z}cqw)` }}
            />
          );
        })}

        {/* Side buttons, halfway down the edge. */}
        <div aria-hidden="true" className="absolute inset-0" style={{ transform: `translateZ(${-DEPTH / 2}cqw)` }}>
          {/* Left: action button, volume up, volume down. */}
          <span className="absolute left-[-1.1cqw] top-[16%] h-[5%] w-[1.6cqw] rounded-l-[0.8cqw] bg-[#55585c]" />
          <span className="absolute left-[-1.1cqw] top-[24%] h-[9%] w-[1.6cqw] rounded-l-[0.8cqw] bg-[#55585c]" />
          <span className="absolute left-[-1.1cqw] top-[35%] h-[9%] w-[1.6cqw] rounded-l-[0.8cqw] bg-[#55585c]" />
          {/* Right: side button. */}
          <span className="absolute right-[-1.1cqw] top-[27%] h-[14%] w-[1.6cqw] rounded-r-[0.8cqw] bg-[#55585c]" />
        </div>

        {/* The face: titanium band, black bezel, screen. */}
        <div className="absolute inset-0 rounded-[16.5cqw] bg-[linear-gradient(140deg,#a3a6aa,#45474a_30%,#8b8e92_55%,#3a3c3f_80%,#9a9da1)] p-[1.1cqw]">
          <div className="h-full rounded-[15.4cqw] bg-black p-[2.6cqw]">
            <div className="relative flex h-full flex-col overflow-hidden rounded-[12.9cqw] bg-black">
              <StatusBar />
              <div className="relative min-h-0 flex-1">
                <Image src={src} alt={alt} fill sizes="(min-width: 1024px) 230px, 55vw" priority className="object-cover object-top" />
                {/* Home indicator, over the tab bar as on the device. */}
                <span aria-hidden="true" className="absolute bottom-[1.6cqw] left-1/2 h-[1.35cqw] w-[36%] -translate-x-1/2 rounded-full bg-white/85" />
              </div>
              {/* Glass: one soft diagonal reflection, faint. */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-[linear-gradient(115deg,rgba(255,255,255,0.10)_0%,rgba(255,255,255,0.03)_28%,transparent_42%)]"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** iOS status bar: 9:41, the Dynamic Island, signal, Wi-Fi and a full battery. */
function StatusBar() {
  return (
    // Fractions of the 393pt screen, which is 92.6cqw wide here: a 54pt bar,
    // the 126 × 37pt island 11pt from the top, the clock at 17pt.
    <div aria-hidden="true" className="relative flex h-[12.7cqw] shrink-0 items-center justify-between px-[6.4cqw] pt-[0.8cqw] text-white">
      <span className="w-[20cqw] text-center text-[4.1cqw] font-semibold tracking-[-0.01em]">9:41</span>
      {/* Dynamic Island. */}
      <span className="absolute left-1/2 top-[2.6cqw] h-[8.7cqw] w-[29.7cqw] -translate-x-1/2 rounded-full bg-black shadow-[0_0_0_0.3cqw_#0d0d0d]" />
      <svg viewBox="0 0 66 12" className="w-[17cqw]" fill="currentColor">
        {/* Signal */}
        <rect x="0" y="8" width="3" height="4" rx="0.8" />
        <rect x="4.6" y="5.6" width="3" height="6.4" rx="0.8" />
        <rect x="9.2" y="3.2" width="3" height="8.8" rx="0.8" />
        <rect x="13.8" y="0.6" width="3" height="11.4" rx="0.8" />
        {/* Wi-Fi */}
        <path d="M29.5 11.6 27.3 9.4a3.1 3.1 0 0 1 4.4 0Z" />
        <path d="M24.9 7a6.5 6.5 0 0 1 9.2 0l-1.5 1.5a4.4 4.4 0 0 0-6.2 0Z" />
        <path d="M22.5 4.6a9.9 9.9 0 0 1 14 0l-1.5 1.5a7.8 7.8 0 0 0-11 0Z" />
        {/* Battery */}
        <rect x="42.5" y="0.8" width="20" height="10.4" rx="3" fill="none" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1" />
        <rect x="44.2" y="2.5" width="16.6" height="7" rx="1.8" />
        <path d="M63.8 4.3a1.9 1.9 0 0 1 0 3.4Z" fillOpacity="0.45" />
      </svg>
    </div>
  );
}

/* ------------------------------------------------------------ the MacBook */

/**
 * A 14-inch MacBook Pro in CSS 3D, in container units of its own wrapper like
 * the iPhone: 312.6 × 221.2 mm, a 3024 × 1964 display behind a thin bezel and
 * the notch, the lid leaning back from a keyboard deck that lies flat in front
 * of it. Lid and deck both get their thickness from stacked layers.
 *
 * Inside the screen: the macOS menu bar (its clock agrees with the board's
 * "Today, Tue"), a browser bar, and the app.
 */
const BEZEL = { side: 2.1, top: 2.4, bottom: 3.4 }; // cqw
const SCREEN_W = 100 - BEZEL.side * 2;
const SCREEN_H = SCREEN_W / (3024 / 1964);
const LID_H = SCREEN_H + BEZEL.top + BEZEL.bottom;
const DECK_D = (221.2 / 312.6) * 100;

/** Keyboard rows, in key units summing to 15: function row, then the five. */
const KEY_ROWS: { h: number; keys: number[] }[] = [
  { h: 5.6, keys: Array(14).fill(15 / 14) },
  { h: 9.2, keys: [...Array(13).fill(1), 2] },
  { h: 9.2, keys: [1.5, ...Array(12).fill(1), 1.5] },
  { h: 9.2, keys: [1.75, ...Array(11).fill(1), 2.25] },
  { h: 9.2, keys: [2.25, ...Array(10).fill(1), 2.75] },
  { h: 9.2, keys: [1, 1, 1, 1.25, 5.75, 1.25, 1, 1, 1, 0.75] },
];
const KEY_GAP = 1;
const KEYBOARD_H = KEY_ROWS.reduce((n, r) => n + r.h + KEY_GAP, -KEY_GAP);

/** Every key's rectangle, laid out once: rows top to bottom, keys left to right. */
const KEYS = (() => {
  const out: { x: number; y: number; w: number; h: number }[] = [];
  let y = 0;
  for (const row of KEY_ROWS) {
    let x = 0;
    for (const u of row.keys) {
      out.push({ x, y, w: u * 10 - KEY_GAP, h: row.h });
      x += u * 10;
    }
    y += row.h + KEY_GAP;
  }
  return out;
})();

function Keyboard() {
  return (
    <svg viewBox={`0 0 150 ${KEYBOARD_H}`} className="block w-full" aria-hidden="true">
      {KEYS.map((k, i) => (
        <rect key={i} x={k.x} y={k.y} width={k.w} height={k.h} rx={1.1} fill="#0c0d0e" stroke="rgba(255,255,255,0.05)" strokeWidth={0.3} />
      ))}
    </svg>
  );
}

function Macbook({ src, alt }: { src: string; alt: string }) {
  return (
    // Size container outside the 3D, as for the iPhone. The bottom padding is
    // room for the deck, which projects below the lid. It's a percentage (of
    // the parent's width, which is this element's), not cqw: an element can't
    // resolve container units against itself, and falls back to the viewport.
    <div className="relative pb-[20%] [container-type:inline-size] [perspective:2400px]">
      <div aria-hidden="true" className="absolute inset-x-[4%] bottom-[2%] h-[9%] rounded-[50%] bg-black/80 blur-2xl" />

      <div
        className="relative [transform-origin:50%_70%] [transform-style:preserve-3d] [transform:rotateX(-14deg)_rotateY(18deg)_rotateZ(-1.5deg)]"
        style={{ height: `${LID_H}cqw` }}
      >
        {/* The lid, leaning back from the hinge. The whole laptop is tipped
            toward the viewer (-14°) so the deck is seen from above; the lid's
            own 24° back leaves it at the iPhone's +10°. */}
        <div className="absolute inset-0 [transform-origin:50%_100%] [transform-style:preserve-3d] [transform:rotateX(24deg)]">
          {[0.4, 0.8, 1.2].map((z, i) => (
            <div
              key={z}
              aria-hidden="true"
              className={cn(
                "absolute inset-0 rounded-b-[0.8cqw] rounded-t-[2.6cqw]",
                i === 2 ? "bg-[#1d1e20]" : "bg-[linear-gradient(135deg,#55585c,#2c2d30_45%,#4a4c50)]",
              )}
              style={{ transform: `translateZ(${-z}cqw)` }}
            />
          ))}

          {/* Face: aluminium rim, black glass, screen. */}
          <div className="absolute inset-0 rounded-b-[0.8cqw] rounded-t-[2.6cqw] border-[0.22cqw] border-[#4b4d51] bg-[#0a0a0b]">
            <div
              className="absolute flex flex-col overflow-hidden rounded-[0.7cqw] bg-black"
              style={{ left: `${BEZEL.side - 0.22}cqw`, top: `${BEZEL.top - 0.22}cqw`, width: `${SCREEN_W}cqw`, height: `${SCREEN_H}cqw` }}
            >
              <MenuBar />
              <BrowserBar />
              <div className="relative min-h-0 flex-1">
                <Image src={src} alt={alt} fill sizes="(min-width: 1024px) 760px, 100vw" priority className="object-cover object-top" />
              </div>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-[linear-gradient(120deg,rgba(255,255,255,0.07)_0%,rgba(255,255,255,0.02)_30%,transparent_45%)]"
              />
            </div>
            {/* The notch, hanging into the menu bar. */}
            <span
              aria-hidden="true"
              className="absolute left-1/2 h-[1.9cqw] w-[9.5cqw] -translate-x-1/2 rounded-b-[0.9cqw] bg-[#0a0a0b]"
              style={{ top: `${BEZEL.top - 0.24}cqw` }}
            />
          </div>
        </div>

        {/* The deck, lying flat in front of the lid. */}
        <div
          className="absolute inset-x-0 top-full [transform-origin:50%_0] [transform-style:preserve-3d] [transform:rotateX(90deg)]"
          style={{ height: `${DECK_D}cqw` }}
        >
          {[0.55, 1.1, 1.65].map((z, i) => (
            <div
              key={z}
              aria-hidden="true"
              className={cn("absolute inset-0 rounded-b-[2.2cqw] rounded-t-[0.6cqw]", i === 2 ? "bg-[#111213]" : "bg-[#25262a]")}
              style={{ transform: `translateZ(${-z}cqw)` }}
            />
          ))}
          <div aria-hidden="true" className="absolute inset-0 rounded-b-[2.2cqw] rounded-t-[0.6cqw] bg-[linear-gradient(180deg,#2f3033,#27282b)]">
            {/* Hinge shadow along the back edge. */}
            <span className="absolute inset-x-0 top-0 h-[2.4cqw] bg-[linear-gradient(180deg,rgba(0,0,0,0.55),transparent)]" />
            <div className="absolute left-[9%] right-[9%] top-[6.5%]">
              <Keyboard />
            </div>
            <span className="absolute bottom-[5%] left-1/2 h-[36%] w-[43%] -translate-x-1/2 rounded-[1.6cqw] bg-[#2b2c2f] shadow-[inset_0_0_0_0.15cqw_rgba(255,255,255,0.05)]" />
          </div>
        </div>
      </div>
    </div>
  );
}

/** macOS menu bar: plain menus on the left; Wi-Fi, battery and the clock on the right. */
function MenuBar() {
  return (
    <div aria-hidden="true" className="flex h-[1.9cqw] shrink-0 items-center justify-between bg-[#141416] px-[1.4cqw] text-[0.95cqw] text-white/85">
      <div className="flex gap-[1.5cqw]">
        {["File", "Edit", "View", "History", "Window", "Help"].map((m) => (
          <span key={m}>{m}</span>
        ))}
      </div>
      <div className="flex items-center gap-[1.2cqw]">
        <svg viewBox="0 0 16 12" className="h-[0.95cqw]" fill="currentColor">
          <path d="M8 11.5 6.2 9.7a2.5 2.5 0 0 1 3.6 0Z" />
          <path d="M4.3 7.8a5.2 5.2 0 0 1 7.4 0l-1.2 1.2a3.5 3.5 0 0 0-5 0Z" />
          <path d="M2.4 5.9a7.9 7.9 0 0 1 11.2 0l-1.2 1.2a6.2 6.2 0 0 0-8.8 0Z" />
        </svg>
        <svg viewBox="0 0 22 11" className="h-[0.9cqw]" fill="currentColor">
          <rect x="0.5" y="0.5" width="18" height="10" rx="2.6" fill="none" stroke="currentColor" strokeOpacity="0.5" />
          <rect x="2" y="2" width="15" height="7" rx="1.4" />
          <path d="M20 3.8a1.7 1.7 0 0 1 0 3.4Z" fillOpacity="0.5" />
        </svg>
        <span>Tue 9:41 AM</span>
      </div>
    </div>
  );
}

/** A browser's top bar: window controls and the address. */
function BrowserBar() {
  return (
    <div aria-hidden="true" className="relative flex h-[3.1cqw] shrink-0 items-center gap-[0.7cqw] border-b border-white/5 bg-[#1b1c1e] px-[1.3cqw]">
      <span className="size-[0.95cqw] rounded-full bg-[#ff5f57]" />
      <span className="size-[0.95cqw] rounded-full bg-[#febc2e]" />
      <span className="size-[0.95cqw] rounded-full bg-[#28c840]" />
      <span className="absolute left-1/2 -translate-x-1/2 rounded-[0.6cqw] bg-[#2a2b2e] px-[2.4cqw] py-[0.35cqw] text-[1.1cqw] text-white/70">
        oobeebets.com/picks
      </span>
    </div>
  );
}
