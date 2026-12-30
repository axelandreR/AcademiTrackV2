/**
 * Ciclos académicos: agrupan uno o más periodos que se ven juntos y comparten fechas.
 * Se editan desde la app (página "Periodos") y se guardan en app_settings bajo la clave
 * CYCLES_SETTING_KEY; mientras no exista esa fila se usan los DEFAULT_CYCLES.
 */
export interface AcademicCycle {
  id: string;
  name: string;
  /** El primero es el principal: con él se guardan las tareas creadas en la app. */
  periodos: string[];
  /** Fechas en formato AAAA-MM-DD. */
  start: string;
  end: string;
  /** Hasta dónde se repiten las tareas que se agregan desde la grilla. */
  taskCutoff: string;
}

export const CYCLES_SETTING_KEY = 'academic_cycles';
const SELECTED_KEY = 'academitrack_cycle';

/** Ciclo cuyos ajustes antiguos (sin sufijo) en app_settings siguen siendo válidos. */
export const LEGACY_CYCLE_ID = '2026-II';

export const DEFAULT_CYCLES: AcademicCycle[] = [
  { id: LEGACY_CYCLE_ID, name: '2026-II', periodos: ['202620', '202632'], start: '2026-08-17', end: '2027-01-17', taskCutoff: '2026-12-31' },
  { id: '2027-I', name: '2027-I', periodos: ['202710', '202701', '202790'], start: '2027-01-01', end: '2027-07-25', taskCutoff: '2027-07-25' }
];

export const parseCycleDate = (value: string): Date => {
  const [y, m, d] = value.split('-').map(Number);
  return new Date(y, m - 1, d);
};

const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

const isCycle = (c: any): c is AcademicCycle =>
  !!c && typeof c.id === 'string' && typeof c.name === 'string' &&
  Array.isArray(c.periodos) && c.periodos.length > 0 &&
  isDate(c.start) && isDate(c.end) && isDate(c.taskCutoff);

export const parseCycles = (raw: string | undefined): AcademicCycle[] => {
  if (!raw) return DEFAULT_CYCLES;
  try {
    const list = JSON.parse(raw);
    if (Array.isArray(list) && list.length > 0 && list.every(isCycle)) return list;
  } catch { /* valor corrupto: se usan los ciclos por defecto */ }
  return DEFAULT_CYCLES;
};

/** El elegido por el usuario; si no hay, el que contiene la fecha de hoy; si no, el primero. */
export const resolveCycle = (cycles: AcademicCycle[]): AcademicCycle => {
  const stored = typeof localStorage !== 'undefined' ? localStorage.getItem(SELECTED_KEY) : null;
  const now = new Date();
  return cycles.find(c => c.id === stored)
    ?? cycles.find(c => parseCycleDate(c.start) <= now && now <= parseCycleDate(c.end))
    ?? cycles[0];
};

export const storeSelectedCycle = (id: string) => localStorage.setItem(SELECTED_KEY, id);
