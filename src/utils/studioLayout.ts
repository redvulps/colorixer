/** Everything the Studio places over its stage, in dp from the top left of the screen area */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface StageInput {
  width: number;
  height: number;
  insets: { top: number; bottom: number; left: number; right: number };
  rampHeight: number;
  /** Height the open popover wants, or null when none is open */
  popover: number | null;
  /** Top of the on-screen keyboard, when it covers part of the stage */
  keyboardTop?: number;
}

export interface StageLayout {
  /** Tools in a column at the left, for wide or short areas, instead of a bar at the bottom */
  side: boolean;
  switcher: Box;
  actions: { right: number; top: number; applyWidth: number };
  ramp: Box;
  dock: Box;
  /** `docked` is false while the keyboard holds the popover away from its button */
  popover: Omit<Box, 'height'> & { bottom: number; maxHeight: number; docked: boolean };
  ball: { cx: number; cy: number; r: number };
  /** How much of the picture is done, in a corner that nothing covers */
  progress: Box;
}

const GUTTER = 16;
const GAP = 8;
const HEADER = 44;
const CARD = 379;
const DOCK = { bar: 64, column: 68, columnHeight: 288 };
/** Below this the ramp's tones get too thin to tap, so it takes a row of its own */
const MIN_RAMP = 260;
/** Least height kept for the sphere above an open popover */
const MIN_STAGE = 120;
const PROGRESS = { width: 52, height: 28 };
/** Where the sphere sits in the free area, and how much of it the sphere takes */
const BALL = { center: 0.46, height: 0.335, width: 0.365 };

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max));

export function stageLayout(input: StageInput): StageLayout {
  return input.width > input.height ? sideLayout(input) : uprightLayout(input);
}

function uprightLayout({
  width,
  height,
  insets,
  rampHeight,
  popover,
  keyboardTop = Infinity,
}: StageInput): StageLayout {
  const left = insets.left + GUTTER;
  const right = width - insets.right - GUTTER;
  const card = Math.min(CARD, right - left);
  const cardX = (left + right - card) / 2;
  const top = insets.top + (insets.top ? GAP : GUTTER);
  const actions = 52 + GAP + HEADER;
  const ramp = {
    x: cardX,
    y: top + HEADER + (insets.top ? 10 : GUTTER),
    width: card,
    height: rampHeight,
  };
  const rampEnd = ramp.y + rampHeight;
  const dock = {
    x: cardX,
    y: height - insets.bottom - 12 - DOCK.bar,
    width: card,
    height: DOCK.bar,
  };
  const typing = keyboardTop - GAP < dock.y - 12;
  const popoverEnd = typing ? keyboardTop - GAP : dock.y - 12;
  const maxHeight = popoverEnd - (typing ? top : rampEnd + MIN_STAGE);
  const free = (popover === null ? dock.y : popoverEnd - Math.min(popover, maxHeight)) - rampEnd;
  return {
    side: false,
    switcher: {
      x: left,
      y: top,
      width: Math.min(267, right - left - actions - GAP),
      height: HEADER,
    },
    actions: { right: width - right, top, applyWidth: 0 },
    ramp,
    dock,
    popover: {
      x: cardX,
      y: popoverEnd - maxHeight,
      width: card,
      bottom: popoverEnd,
      maxHeight,
      docked: !typing,
    },
    ball: {
      cx: width / 2,
      cy: rampEnd + free * BALL.center,
      r: Math.max(24, Math.min(width * BALL.width, free * BALL.height)),
    },
    progress: { ...PROGRESS, x: right - PROGRESS.width, y: rampEnd + GAP },
  };
}

function sideLayout({
  width,
  height,
  insets,
  rampHeight,
  popover,
  keyboardTop = Infinity,
}: StageInput): StageLayout {
  const margin = height < 480 ? GAP : GUTTER;
  const roomy = width >= 1000;
  const left = insets.left + GUTTER;
  const right = width - insets.right - GUTTER;
  const top = insets.top + margin;
  const bottom = Math.min(height - insets.bottom, keyboardTop) - margin;
  const applyWidth = roomy ? 140 : 104;
  const switcher = { x: left, y: top, width: roomy ? 300 : 240, height: HEADER };
  const rampLeft = left + switcher.width + 12;
  const rampRight = right - applyWidth - HEADER - 52 - 2 * GAP - 12;
  const inline = rampRight - rampLeft >= MIN_RAMP;
  const rampWidth = Math.min(CARD, inline ? rampRight - rampLeft : right - left);
  const centered = (width - rampWidth) / 2;
  const ramp = {
    x: inline ? clamp(centered, rampLeft, rampRight - rampWidth) : centered,
    y: inline ? top : top + HEADER + GAP,
    width: rampWidth,
    height: rampHeight,
  };
  const start = top + HEADER + GAP;
  const dockEnd = height - insets.bottom - margin;
  const dockHeight = Math.min(DOCK.columnHeight, dockEnd - start);
  const dock = {
    x: left,
    y: clamp(top + 134, start, dockEnd - dockHeight),
    width: DOCK.column,
    height: dockHeight,
  };
  const popoverX = left + DOCK.column + GUTTER;
  const popoverWidth = Math.min(CARD, right - popoverX);
  // Below the ramp too, unless the ramp has its own row and that would leave no room
  const popoverStart = inline ? Math.max(start, ramp.y + rampHeight + 4) : start;
  const maxHeight = bottom - popoverStart;
  const popoverHeight = Math.min(popover ?? 0, maxHeight);
  const popoverY = clamp(dock.y + 26, popoverStart, bottom - popoverHeight);
  const rampEnd = ramp.y + rampHeight;
  const free = height - insets.bottom - rampEnd;
  const covered = popover === null ? 0 : popoverX + popoverWidth;
  const reach = popover === null ? width / 2 - popoverX : (width - covered) / 2;
  return {
    side: true,
    switcher,
    actions: { right: width - right, top, applyWidth },
    ramp,
    dock,
    popover: {
      x: popoverX,
      y: popoverY,
      width: popoverWidth,
      bottom: popoverY + popoverHeight,
      maxHeight,
      docked: true,
    },
    ball: {
      cx: (covered + width) / 2,
      cy: rampEnd + free * BALL.center,
      r: Math.max(24, Math.min(reach * 0.85, free * BALL.height)),
    },
    progress: {
      ...PROGRESS,
      x: right - PROGRESS.width,
      y: height - insets.bottom - margin - PROGRESS.height,
    },
  };
}
