/**
 * The page's controls, built for a phone: one bar along the bottom with the
 * quantity picker and a button that opens a panel holding everything else.
 */

export interface Choice {
  readonly value: string;
  readonly label: string;
}

export interface MaterialMenu {
  readonly choices: readonly Choice[];
  readonly value: string;
  /** The years the chosen material has weathered. */
  readonly years?: number;
  /** The chosen material's own settings. */
  readonly settings: ReadonlyArray<{ readonly param: string; readonly label: string; readonly choices: readonly Choice[]; readonly value: string }>;
}

export interface ControlsOptions {
  readonly modes: readonly Choice[];
  readonly mode: string;
  readonly debugViews: readonly Choice[];
  readonly debugView: string;
  readonly quantities: readonly Choice[];
  readonly quantity: string;
  readonly caches: readonly string[];
  readonly cache: string;
  readonly radiusInSpacings: number;
  /** Present when the cache has flow, which every material needs. */
  readonly material?: MaterialMenu;
  /** Present when the cache has flow. */
  readonly flow?: { readonly routing: string; readonly dripThresholdDegrees: number };
}

export interface ControlsHandlers {
  mode(value: string): void;
  /** Choosing a debug view also switches to Debug mode. */
  debugView(value: string): void;
  quantity(value: string): void;
  radius(inSpacings: number): void;
  /** Chooses a material, or none for an empty string. */
  material(value: string): void;
  materialYears(years: number): void;
  materialSetting(param: string, value: string): void;
  routing(mode: string): void;
  dripThreshold(degrees: number): void;
  view(name: FixedView): void;
  cache(name: string): void;
  savePng(): void;
}

export type FixedView = 'front' | 'side' | 'threeQuarter';

export interface Controls {
  /** Shows `value` as the chosen mode, without calling the handler. */
  setMode(value: string): void;
  /** Shows a newly weathered material and the quantities it brings, without calling a handler. */
  setMaterial(material: MaterialMenu, quantities: readonly Choice[], quantity: string): void;
  /** Dims the controls while the page works. */
  setBusy(busy: boolean): void;
  /** Replaces the status lines at the foot of the panel. */
  setStatus(lines: readonly string[]): void;
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

function setChoices(s: HTMLSelectElement, choices: readonly Choice[], value: string): void {
  s.replaceChildren(...choices.map((choice) => {
    const option = element('option', undefined, choice.label);
    option.value = choice.value;
    return option;
  }));
  s.value = value;
}

function select(choices: readonly Choice[], value: string, onChange: (value: string) => void): HTMLSelectElement {
  const s = element('select');
  setChoices(s, choices, value);
  s.addEventListener('change', () => onChange(s.value));
  return s;
}

/** A labelled slider that reports its value when released. */
function slider(
  label: (value: number) => string,
  range: { min: number; max: number; step: number; value: number },
  onChange: (value: number) => void,
): HTMLElement {
  const row = element('label', 'slider');
  const caption = element('span', undefined, label(range.value));
  const input = element('input');
  Object.assign(input, { type: 'range', min: String(range.min), max: String(range.max), step: String(range.step), value: String(range.value) });
  input.addEventListener('input', () => { caption.textContent = label(Number(input.value)); });
  input.addEventListener('change', () => onChange(Number(input.value)));
  row.append(caption, input);
  return row;
}

function section(title: string, ...children: HTMLElement[]): HTMLElement {
  const s = element('section');
  s.append(element('h2', undefined, title), ...children);
  return s;
}

function button(text: string, onClick: () => void): HTMLButtonElement {
  const b = element('button', undefined, text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

/** The end of the years slider, unless the URL asks for more. */
const MOST_YEARS = 150;

export function createControls(root: HTMLElement, options: ControlsOptions, on: ControlsHandlers, spacing: number): Controls {
  const panel = element('div', 'panel');
  panel.hidden = true;
  const bar = element('div', 'bar');

  const segments = element('div', 'segments');
  const modeButtons = options.modes.map((choice) => {
    const b = button(choice.label, () => {
      setMode(choice.value);
      on.mode(choice.value);
    });
    b.dataset.value = choice.value;
    return b;
  });
  const setMode = (value: string) => {
    for (const b of modeButtons) b.classList.toggle('active', b.dataset.value === value);
  };
  setMode(options.mode);
  segments.append(...modeButtons);

  const quantity = select(options.quantities, options.quantity, on.quantity);
  quantity.className = 'quantity';
  quantity.setAttribute('aria-label', 'Quantity shown');
  const more = button('More', () => {
    panel.hidden = !panel.hidden;
    more.classList.toggle('active', !panel.hidden);
  });
  bar.append(segments, quantity, more);

  const materialSection = ({ choices, value, years, settings }: MaterialMenu) => {
    const children: HTMLElement[] = [select(choices, value, on.material)];
    if (years !== undefined) {
      children.push(slider((y) => `Years: ${y}`, { min: 1, max: Math.max(MOST_YEARS, years), step: 1, value: Math.max(1, Math.round(years)) }, on.materialYears));
    }
    for (const setting of settings) {
      const s = select(setting.choices, setting.value, (v) => on.materialSetting(setting.param, v));
      s.setAttribute('aria-label', setting.label);
      children.push(s);
    }
    return section('Material', ...children);
  };
  let materialShown = options.material?.value;
  let materialShownIn = options.material && materialSection(options.material);
  if (materialShownIn) panel.append(materialShownIn);

  panel.append(section('Debug view', select(options.debugViews, options.debugView, on.debugView)));

  panel.append(section('Field',
    slider(
      (r) => `Kernel radius: ${r.toFixed(2)} spacings (${(r * spacing).toPrecision(3)})`,
      { min: 1, max: 4, step: 0.25, value: options.radiusInSpacings },
      on.radius,
    ),
  ));

  if (options.flow) {
    panel.append(section('Flow',
      select([
        { value: 'downhill', label: 'Downhill (two neighbours)' },
        { value: 'adaptive', label: 'By slope (sheet to threads)' },
        { value: 'multiple', label: 'Multiple directions (sheet)' },
        { value: 'single', label: 'Single direction (threads)' },
      ], options.flow.routing, on.routing),
      slider(
        (d) => `Drip below horizontal: ${d}°`,
        { min: 0, max: 90, step: 1, value: options.flow.dripThresholdDegrees },
        on.dripThreshold,
      ),
    ));
  }

  const views = element('div', 'buttons');
  views.append(
    button('Front', () => on.view('front')),
    button('Side', () => on.view('side')),
    button('Three-quarter', () => on.view('threeQuarter')),
  );
  panel.append(section('View', views));

  panel.append(section('Cache', select(options.caches.map((c) => ({ value: c, label: c })), options.cache, on.cache)));
  const save = element('div', 'buttons');
  save.append(button('Save PNG', on.savePng));
  panel.append(save);

  const status = element('div', 'status');
  panel.append(status);
  root.append(panel, bar);

  return {
    setMode,
    setMaterial(material, quantities, shown) {
      setChoices(quantity, quantities, shown);
      // The same material keeps its controls, so a slider moved by keyboard keeps the focus.
      if (material.value === materialShown) return;
      const section = materialSection(material);
      materialShownIn?.replaceWith(section);
      materialShownIn = section;
      materialShown = material.value;
    },
    setBusy: (busy) => { root.classList.toggle('busy', busy); },
    setStatus(lines) {
      status.replaceChildren(...lines.map((line) => element('div', undefined, line)));
    },
  };
}
