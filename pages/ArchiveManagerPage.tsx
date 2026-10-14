import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useData } from '../context/DataContext';
import { ProcessedSchedule, NrcCatalogEntry } from '../types';
import { ACTIVE_PERIODO, COLORS, SEMESTER_START_DATE, SEMESTER_END_DATE } from '../constants';
import { Search, Edit2, UserMinus, Calendar, MapPin, Clock, Filter, ArrowLeft, Layers, Trash2, PlusCircle, AlertCircle, Undo2, X, FileX } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import ArchiveEditModal from '../components/ArchiveEditModal';
import ConfirmDialog from '../components/ConfirmDialog';
import DuplicatesReportModal from '../components/DuplicatesReportModal';

// Con ~5,500 registros del periodo activo, filtrar y volver a pintar la tabla en CADA
// tecla (y sin límite de filas) es lo que se sentía como demora al escribir el NRC: un
// término corto ("3") puede matchear miles de filas y el DOM las renderiza todas antes
// de que termines de escribir el siguiente dígito. Debounce + tope de resultados lo
// resuelve sin cambiar el comportamiento de búsqueda.
const SEARCH_DEBOUNCE_MS = 250;
const MAX_RESULTS = 100;
// Tiempo que queda disponible el "Deshacer" tras eliminar una fila.
const UNDO_MS = 15000;
const MAX_UNPROGRAMMED_LIST = 200;

const pad2 = (n: number) => String(n).padStart(2, '0');
const fmtDate = (d: Date) => (d instanceof Date && !isNaN(d.getTime())) ? `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}` : '—';

const ArchiveManagerPage: React.FC = () => {
    const { allSchedules, isLoading, saveScheduleCloud, removeScheduleRows, nrcCatalog } = useData();
    // Si se llega desde el visualizador de horarios (?nrc=XXXX) se muestran TODAS las filas de
    // ese NRC exacto (no por coincidencia parcial) para elegir cuál programar.
    const [searchParams] = useSearchParams();
    const [exactNrc, setExactNrc] = useState<string | null>(() => searchParams.get('nrc')?.trim() || null);
    const [searchTerm, setSearchTerm] = useState(() => searchParams.get('nrc')?.trim() || '');
    const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('');
    const [filterType, setFilterType] = useState<'all' | 'academic' | 'admin'>('all');
    const [editingSchedule, setEditingSchedule] = useState<ProcessedSchedule | null>(null);
    const [pendingRemoval, setPendingRemoval] = useState<ProcessedSchedule | null>(null);
    const [isDuplicatesOpen, setIsDuplicatesOpen] = useState(false);
    // Modo "ingresar programación": editingSchedule es un borrador (fila nueva de un NRC).
    const [isNewRow, setIsNewRow] = useState(false);
    const [pendingDelete, setPendingDelete] = useState<ProcessedSchedule | null>(null);
    const [undo, setUndo] = useState<{ rows: ProcessedSchedule[]; label: string } | null>(null);
    const undoTimer = useRef<number | undefined>(undefined);
    const [showUnprogrammed, setShowUnprogrammed] = useState(false);
    const navigate = useNavigate();

    useEffect(() => {
        const timer = setTimeout(() => setDebouncedSearchTerm(searchTerm), SEARCH_DEBOUNCE_MS);
        return () => clearTimeout(timer);
    }, [searchTerm]);

    // Filtrado de datos (usa el término debounced, no el que se está tecleando)
    const matchingSchedules = useMemo(() => {
        if (exactNrc) return allSchedules.filter(s => s.nrc === exactNrc);
        if (!debouncedSearchTerm && filterType === 'all') return [];

        const term = debouncedSearchTerm.toLowerCase();
        return allSchedules.filter(s => {
            const matchesSearch =
                !term ||
                s.nrc?.toLowerCase().includes(term) ||
                s.courseName?.toLowerCase().includes(term) ||
                s.instructor?.toLowerCase().includes(term) ||
                s.courseCode?.toLowerCase().includes(term);

            const matchesType =
                filterType === 'all' ||
                (filterType === 'academic' && !s.isAdministrative) ||
                (filterType === 'admin' && s.isAdministrative);

            return matchesSearch && matchesType;
        });
    }, [allSchedules, debouncedSearchTerm, filterType, exactNrc]);

    const filteredSchedules = useMemo(() => matchingSchedules.slice(0, MAX_RESULTS), [matchingSchedules]);
    const hiddenResultsCount = matchingSchedules.length - filteredSchedules.length;

    const isSearchActive = searchTerm.length > 0 || filterType !== 'all' || !!exactNrc;

    // NRC con al menos una fila de programación académica, y NRC conocidos (nrc_catalog) que ya no
    // tienen ninguna: "sin programación" — se les puede ingresar desde aquí.
    const nrcsWithRows = useMemo(() => {
        const set = new Set<string>();
        allSchedules.forEach(s => { if (!s.isAdministrative && s.nrc) set.add(s.nrc); });
        return set;
    }, [allSchedules]);
    const unprogrammed = useMemo(() => nrcCatalog.filter(e => !nrcsWithRows.has(e.nrc)), [nrcCatalog, nrcsWithRows]);
    const unprogrammedShown = useMemo(() => {
        const t = searchTerm.trim().toLowerCase();
        const list = t ? unprogrammed.filter(e => e.nrc.includes(t) || e.courseName.toLowerCase().includes(t) || e.block.toLowerCase().includes(t)) : unprogrammed;
        return list.slice(0, MAX_UNPROGRAMMED_LIST);
    }, [unprogrammed, searchTerm]);

    // NRC que el usuario está buscando (exacto desde el visualizador, o un número escrito en el buscador).
    const queryNrc = exactNrc || (/^\d{3,}$/.test(debouncedSearchTerm.trim()) ? debouncedSearchTerm.trim() : null);
    const catalogEntryForQuery = queryNrc && !nrcsWithRows.has(queryNrc) ? nrcCatalog.find(e => e.nrc === queryNrc) : undefined;
    const unknownNrc = !!queryNrc && !nrcsWithRows.has(queryNrc) && !catalogEntryForQuery && matchingSchedules.length === 0;

    useEffect(() => () => window.clearTimeout(undoTimer.current), []);

    // Borrador de una fila nueva para un NRC (los datos del curso vienen de una fila hermana o de su ficha).
    const startNewRow = (base: Pick<ProcessedSchedule, 'nrc' | 'courseCode' | 'courseName' | 'activity' | 'meetingType' | 'block' | 'career' | 'semestre' | 'aforo' | 'periodo'> & { codCarrera?: string; color?: string }) => {
        const periodo = base.periodo || ACTIVE_PERIODO;
        const draft: ProcessedSchedule = {
            id: `sched-${periodo}-${base.nrc}-m${Date.now().toString(36)}`,
            courseCode: base.courseCode || '', courseName: base.courseName || '', activity: base.activity || '',
            meetingType: base.meetingType || '', block: base.block || '',
            instructor: '', instructorId: '', room: '', building: '',
            days: [], startTime: '', endTime: '',
            startDate: new Date(SEMESTER_START_DATE), endDate: new Date(SEMESTER_END_DATE),
            career: base.career || '', codCarrera: base.codCarrera || '',
            nrc: base.nrc, color: base.color || COLORS[(parseInt(base.nrc, 10) || 0) % COLORS.length],
            weeklyHours: 0, aforo: base.aforo || 0, periodo, semestre: base.semestre || '',
            modality: /VIRTUAL|REMT/i.test(base.meetingType || '') ? 'virtual' : 'presencial'
        };
        setIsNewRow(true);
        setEditingSchedule(draft);
    };
    const startNewRowFromCatalog = (e: NrcCatalogEntry) => startNewRow(e);

    const requestDelete = (s: ProcessedSchedule) => setPendingDelete(s);

    const confirmDelete = async () => {
        const s = pendingDelete;
        setPendingDelete(null);
        if (!s) return;
        const ok = await removeScheduleRows([s]);
        if (!ok) return;
        window.clearTimeout(undoTimer.current);
        // Varias eliminaciones seguidas se deshacen juntas.
        setUndo(prev => {
            const rows = [...(prev?.rows || []), s];
            return { rows, label: rows.length === 1 ? `NRC ${s.nrc} · ${s.days.join('/') || 'sin días'} ${s.startTime}-${s.endTime}` : `${rows.length} filas` };
        });
        undoTimer.current = window.setTimeout(() => setUndo(null), UNDO_MS);
    };

    const handleUndo = async () => {
        const u = undo;
        if (!u) return;
        window.clearTimeout(undoTimer.current);
        setUndo(null);
        await saveScheduleCloud(u.rows);
    };

    const handleSave = async (updated: ProcessedSchedule | ProcessedSchedule[]) => {
        try {
            await saveScheduleCloud(updated);
            setEditingSchedule(null);
            setIsNewRow(false);
        } catch (error) {
            console.error("Error al guardar en el registro base:", error);
            alert("No se pudo guardar el cambio.");
        }
    };

    const handleRemoveInstructor = (s: ProcessedSchedule) => setPendingRemoval(s);

    const confirmRemoveInstructor = async () => {
        const s = pendingRemoval;
        setPendingRemoval(null);
        if (!s) return;
        await saveScheduleCloud({ ...s, instructor: '', instructorId: '' });
    };

    if (isLoading) {
        return (
            <div className="min-h-screen bg-slate-50 flex items-center justify-center">
                <div className="flex flex-col items-center gap-4">
                    <div className="w-12 h-12 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
                    <p className="text-slate-500 font-medium animate-pulse">Cargando Registro Base...</p>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-slate-50 pb-20">
            <ArchiveEditModal
                isOpen={!!editingSchedule}
                onClose={() => { setEditingSchedule(null); setIsNewRow(false); }}
                onSave={handleSave}
                schedule={editingSchedule}
                isNew={isNewRow}
            />

            <DuplicatesReportModal
                isOpen={isDuplicatesOpen}
                schedules={allSchedules}
                onClose={() => setIsDuplicatesOpen(false)}
                onViewNrc={(nrc) => { setIsDuplicatesOpen(false); setFilterType('all'); setExactNrc(nrc); setSearchTerm(nrc); }}
            />

            {/* Header */}
            <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
                <div className="max-w-7xl mx-auto px-4 h-20 flex items-center justify-between gap-6">
                    <div className="flex items-center gap-4">
                        <button
                            onClick={() => navigate('/')}
                            className="p-2 hover:bg-slate-100 rounded-xl transition-colors text-slate-400 hover:text-slate-600"
                        >
                            <ArrowLeft size={24} />
                        </button>
                        <div>
                            <h1 className="text-2xl font-black text-slate-900 leading-none">Gestión de Registro Base</h1>
                            <p className="text-sm text-slate-400 font-medium mt-1">Control maestro de programación y carga académica</p>
                        </div>
                    </div>

                    <div className="flex-1 max-w-xl relative group">
                        <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-blue-500 transition-colors" size={20} />
                        <input
                            type="text"
                            placeholder="Buscar por NRC, Instructor o Curso..."
                            value={searchTerm}
                            onChange={(e) => { setExactNrc(null); setSearchTerm(e.target.value); }}
                            className="w-full bg-slate-100 border-transparent focus:bg-white focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 rounded-2xl py-3 pl-12 pr-4 text-slate-900 font-medium transition-all"
                        />
                    </div>

                    <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-xl">
                        <button
                            onClick={() => setFilterType('all')}
                            className={`px-4 py-2 rounded-lg text-sm font-bold transition-all ${filterType === 'all' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                        >
                            Todos
                        </button>
                        <button
                            onClick={() => setFilterType('academic')}
                            className={`px-4 py-2 rounded-lg text-sm font-bold transition-all ${filterType === 'academic' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                        >
                            Académicos
                        </button>
                        <button
                            onClick={() => setFilterType('admin')}
                            className={`px-4 py-2 rounded-lg text-sm font-bold transition-all ${filterType === 'admin' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                        >
                            Admin
                        </button>
                    </div>

                    <button
                        onClick={() => setIsDuplicatesOpen(true)}
                        className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold text-amber-700 bg-amber-50 border border-amber-100 hover:bg-amber-100 transition-all shrink-0"
                        title="Buscar sesiones (NRC + fecha + horario) que aparecen en más de una fila del horario real"
                    >
                        <Layers size={16} />
                        Duplicados
                    </button>

                    <button
                        onClick={() => setShowUnprogrammed(v => !v)}
                        className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold border transition-all shrink-0 ${showUnprogrammed ? 'text-white bg-slate-900 border-slate-900' : 'text-slate-700 bg-white border-slate-200 hover:bg-slate-50'}`}
                        title="NRC conocidos que no tienen ninguna fila de programación"
                    >
                        <FileX size={16} />
                        Sin programación ({unprogrammed.length})
                    </button>
                </div>
            </header>

            {/* Main Content */}
            <main className="max-w-7xl mx-auto px-4 mt-8">
                {exactNrc && filteredSchedules.length > 0 && (
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 bg-blue-50 border border-blue-100 text-blue-700 rounded-2xl px-5 py-3 text-sm font-bold">
                        <span>
                            Filas del NRC <span className="font-black">{exactNrc}</span>
                            {filteredSchedules[0]?.courseName ? ` · ${filteredSchedules[0].courseName}` : ''} ({filteredSchedules.length} {filteredSchedules.length === 1 ? 'fila' : 'filas'}). Elige la que quieres programar con el lápiz.
                        </span>
                        <div className="flex items-center gap-4">
                            {filteredSchedules[0] && (
                                <button onClick={() => startNewRow(filteredSchedules[0])} className="flex items-center gap-1.5 text-emerald-700 hover:text-emerald-900 font-black text-xs uppercase tracking-wider">
                                    <PlusCircle size={14} />Agregar fila
                                </button>
                            )}
                            <button onClick={() => { setExactNrc(null); setSearchTerm(''); }} className="text-blue-600 hover:text-blue-800 font-black text-xs uppercase tracking-wider">Quitar filtro</button>
                        </div>
                    </div>
                )}
                {catalogEntryForQuery && !showUnprogrammed && (
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 bg-amber-50 border border-amber-200 text-amber-800 rounded-2xl px-5 py-3 text-sm font-bold">
                        <span>
                            <span className="font-black">NRC {catalogEntryForQuery.nrc}</span>
                            {catalogEntryForQuery.courseName ? ` · ${catalogEntryForQuery.courseName}` : ''}: <span className="font-black">NRC sin programación.</span>{' '}
                            Para ingresar programación,{' '}
                            <button onClick={() => startNewRowFromCatalog(catalogEntryForQuery)} className="underline decoration-2 underline-offset-2 font-black hover:text-amber-950">haz clic aquí</button>.
                        </span>
                    </div>
                )}
                {showUnprogrammed && (
                    <div className="bg-white rounded-3xl shadow-xl shadow-slate-200/50 border border-slate-200 overflow-hidden">
                        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
                            <div>
                                <p className="text-sm font-black text-slate-900">NRC sin programación ({unprogrammed.length})</p>
                                <p className="text-xs font-medium text-slate-400 mt-0.5">NRC conocidos en la BD que no tienen ninguna fila de horario. Usa el buscador para filtrar por NRC, curso o bloque.</p>
                            </div>
                            <button onClick={() => setShowUnprogrammed(false)} className="text-slate-400 hover:text-slate-700 p-2 rounded-xl hover:bg-slate-100" aria-label="Cerrar listado"><X size={18} /></button>
                        </div>
                        {unprogrammedShown.length === 0 ? (
                            <p className="py-16 text-center text-sm font-bold text-slate-400">No hay NRC sin programación{searchTerm ? ' con ese criterio' : ''}.</p>
                        ) : (
                            <table className="w-full border-collapse">
                                <thead>
                                    <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-black text-slate-400 uppercase tracking-wider">
                                        <th className="px-6 py-3">NRC</th><th className="px-6 py-3">Curso</th><th className="px-6 py-3">Bloque</th><th className="px-6 py-3">Carrera</th><th className="px-6 py-3 text-center">Acción</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {unprogrammedShown.map(e => (
                                        <tr key={`${e.periodo}-${e.nrc}`} className="hover:bg-slate-50/50">
                                            <td className="px-6 py-3 text-sm font-black text-slate-900">{e.nrc}</td>
                                            <td className="px-6 py-3 text-sm font-bold text-slate-700">{e.courseName || '—'}<span className="block text-[10px] font-bold text-slate-400">{e.courseCode}</span></td>
                                            <td className="px-6 py-3 text-xs font-bold text-slate-500">{e.block || '—'}</td>
                                            <td className="px-6 py-3 text-xs font-bold text-slate-500">{e.career || '—'}</td>
                                            <td className="px-6 py-3 text-center">
                                                <button onClick={() => startNewRowFromCatalog(e)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-black uppercase tracking-wide text-emerald-700 bg-emerald-50 border border-emerald-100 hover:bg-emerald-100">
                                                    <PlusCircle size={14} />Ingresar programación
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        )}
                        {unprogrammed.length > unprogrammedShown.length && !searchTerm && (
                            <p className="py-3 text-center text-xs font-bold text-amber-700 bg-amber-50 border-t border-amber-100">Mostrando {unprogrammedShown.length} de {unprogrammed.length}: usa el buscador para acotar.</p>
                        )}
                    </div>
                )}
                {!showUnprogrammed && (
                <div className="bg-white rounded-3xl shadow-xl shadow-slate-200/50 border border-slate-200 overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full border-collapse">
                            <thead>
                                <tr className="bg-slate-50 border-b border-slate-200">
                                    <th className="px-6 py-4 text-left text-xs font-black text-slate-400 uppercase tracking-wider">NRC / ID</th>
                                    <th className="px-6 py-4 text-left text-xs font-black text-slate-400 uppercase tracking-wider">Curso / Actividad</th>
                                    <th className="px-6 py-4 text-left text-xs font-black text-slate-400 uppercase tracking-wider">Instructor</th>
                                    <th className="px-6 py-4 text-left text-xs font-black text-slate-400 uppercase tracking-wider">Programación</th>
                                    <th className="px-6 py-4 text-left text-xs font-black text-slate-400 uppercase tracking-wider">Horas Sem.</th>
                                    <th className="px-6 py-4 text-center text-xs font-black text-slate-400 uppercase tracking-wider">Acciones</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {filteredSchedules.map((s) => (
                                    <tr key={s.id} className="hover:bg-slate-50/50 transition-colors group">
                                        <td className="px-6 py-5">
                                            <div className="flex flex-col">
                                                <span className="text-sm font-black text-slate-900">{s.nrc || 'N/A'}</span>
                                                <span className="text-[10px] font-bold text-slate-400">{s.courseCode}</span>
                                            </div>
                                        </td>
                                        <td className="px-6 py-5">
                                            <div className="flex flex-col max-w-xs">
                                                <span className="text-sm font-bold text-slate-700 truncate">{s.courseName}</span>
                                                <div className="flex items-center gap-1 mt-1">
                                                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-black uppercase ${s.isAdministrative ? 'bg-amber-100 text-amber-700' : 'bg-blue-100 text-blue-700'}`}>
                                                        {s.isAdministrative ? 'Administrativo' : 'Académico'}
                                                    </span>
                                                </div>
                                            </div>
                                        </td>
                                        <td className="px-6 py-5">
                                            <div className="flex items-center gap-3">
                                                <div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 font-black text-xs">
                                                    {s.instructor?.split(' ').map((n: string) => n[0]).join('').slice(0, 2)}
                                                </div>
                                                <span className="text-sm font-bold text-slate-600">{s.instructor || 'SIN ASIGNAR'}</span>
                                            </div>
                                        </td>
                                        <td className="px-6 py-5">
                                            <div className="flex flex-col gap-1">
                                                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-500">
                                                    <Calendar size={14} className="text-blue-500" />
                                                    {s.days.length > 0 ? s.days.join(', ') : 'Sin días definidos'}
                                                </div>
                                                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-500">
                                                    <span className="w-[14px] text-center text-blue-500 text-[10px] font-black">▸</span>
                                                    {fmtDate(s.startDate)} – {fmtDate(s.endDate)}
                                                </div>
                                                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-500">
                                                    <Clock size={14} className="text-blue-500" />
                                                    {s.startTime} - {s.endTime}
                                                </div>
                                                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-500">
                                                    <MapPin size={14} className="text-blue-500" />
                                                    {s.building} - {s.room}
                                                </div>
                                            </div>
                                        </td>
                                        <td className="px-6 py-5">
                                            <div className="flex flex-col items-center">
                                                <span className="text-sm font-black text-slate-900 bg-slate-100 px-3 py-1 rounded-lg">
                                                    {s.weeklyHours.toFixed(2)}
                                                </span>
                                                <span className="text-[10px] font-bold text-slate-400 mt-1 uppercase">H. Semanales</span>
                                            </div>
                                        </td>
                                        <td className="px-6 py-5 text-center">
                                            <div className="flex items-center justify-center gap-2 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                                                <button
                                                    onClick={() => { setIsNewRow(false); setEditingSchedule(s); }}
                                                    className="p-2 hover:bg-blue-50 text-blue-400 hover:text-blue-600 rounded-xl transition-all"
                                                    title="Editar Bloque"
                                                >
                                                    <Edit2 size={18} />
                                                </button>
                                                {s.instructor && (
                                                    <button
                                                        onClick={() => handleRemoveInstructor(s)}
                                                        className="p-2 hover:bg-rose-50 text-rose-400 hover:text-rose-600 rounded-xl transition-all"
                                                        title="Remover Instructor"
                                                    >
                                                        <UserMinus size={18} />
                                                    </button>
                                                )}
                                                <button
                                                    onClick={() => requestDelete(s)}
                                                    className="p-2 hover:bg-rose-50 text-rose-400 hover:text-rose-600 rounded-xl transition-all"
                                                    title="Eliminar fila"
                                                    aria-label={`Eliminar fila del NRC ${s.nrc}`}
                                                >
                                                    <Trash2 size={18} />
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                        {hiddenResultsCount > 0 && (
                            <div className="py-4 px-6 bg-amber-50 border-t border-amber-100 text-center text-xs font-bold text-amber-700">
                                Mostrando los primeros {MAX_RESULTS} de {matchingSchedules.length} resultados — refina la búsqueda (ej. agrega más dígitos del NRC) para ver el resto.
                            </div>
                        )}
                        {filteredSchedules.length === 0 && (
                            <div className="py-24 flex flex-col items-center justify-center text-slate-400">
                                {!isSearchActive ? (
                                    <>
                                        <Filter size={48} className="mb-4 opacity-20 text-blue-500" />
                                        <p className="font-black text-slate-900 text-lg">Busca o filtra para comenzar</p>
                                        <p className="text-sm font-medium text-slate-400 mt-2">Ingresa un NRC, instructor o usa los botones de filtro superiores.</p>
                                    </>
                                ) : catalogEntryForQuery ? (
                                    <>
                                        <FileX size={48} className="mb-4 text-amber-400" />
                                        <p className="font-black text-slate-900 text-lg">NRC {catalogEntryForQuery.nrc} sin programación</p>
                                        <p className="text-sm font-medium text-slate-400 mt-2 max-w-md text-center">{catalogEntryForQuery.courseName || 'Este NRC'} no tiene ninguna fila de horario.</p>
                                        <button onClick={() => startNewRowFromCatalog(catalogEntryForQuery)} className="mt-5 flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black uppercase tracking-widest shadow-lg shadow-emerald-100">
                                            <PlusCircle size={16} />Ingresar programación
                                        </button>
                                    </>
                                ) : unknownNrc ? (
                                    <>
                                        <AlertCircle size={48} className="mb-4 text-rose-300" />
                                        <p className="font-black text-slate-900 text-lg">El NRC {queryNrc} no se encuentra en la BD</p>
                                        <p className="text-sm font-medium text-slate-400 mt-2 max-w-md text-center">Verifica el número. Si es un NRC nuevo, primero debe cargarse desde "Actualizar BD" con el archivo de Cardex.</p>
                                        <button onClick={() => { setExactNrc(null); setSearchTerm(''); setFilterType('all') }} className="mt-4 text-blue-600 font-black text-sm uppercase">Limpiar filtros</button>
                                    </>
                                ) : (
                                    <>
                                        <Search size={48} className="mb-4 opacity-20" />
                                        <p className="font-bold">No se encontraron bloques con esos criterios</p>
                                        <button onClick={() => { setExactNrc(null); setSearchTerm(''); setFilterType('all') }} className="mt-4 text-blue-600 font-black text-sm uppercase">Limpiar filtros</button>
                                    </>
                                )}
                            </div>
                        )}
                    </div>
                </div>
                )}
            </main>

            <ConfirmDialog
                isOpen={pendingDelete !== null}
                title="Eliminar fila"
                message={pendingDelete
                    ? `Se eliminará de la BD la fila del NRC ${pendingDelete.nrc} (${pendingDelete.days.join('/') || 'sin días'} ${pendingDelete.startTime}-${pendingDelete.endTime}, del ${fmtDate(pendingDelete.startDate)} al ${fmtDate(pendingDelete.endDate)}${pendingDelete.instructor ? `, instructor ${pendingDelete.instructor}` : ''}).`
                        + (!pendingDelete.isAdministrative && allSchedules.filter(r => !r.isAdministrative && r.nrc === pendingDelete.nrc).length <= 1
                            ? ' Es la única fila del NRC: quedará "sin programación" y podrás ingresarla de nuevo.'
                            : '')
                        + ' Podrás deshacerlo durante unos segundos.'
                    : ''}
                confirmLabel="Eliminar"
                variant="danger"
                onCancel={() => setPendingDelete(null)}
                onConfirm={confirmDelete}
            />

            {undo && (
                <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[500] bg-slate-900 text-white rounded-2xl shadow-2xl px-5 py-3 flex items-center gap-4 text-sm font-bold max-w-[92vw]">
                    <span className="truncate">{undo.rows.length === 1 ? 'Fila eliminada' : 'Filas eliminadas'} · {undo.label}</span>
                    <button onClick={handleUndo} className="flex items-center gap-1.5 text-amber-300 hover:text-amber-200 font-black uppercase text-xs tracking-wider shrink-0">
                        <Undo2 size={16} />Deshacer
                    </button>
                    <button onClick={() => { window.clearTimeout(undoTimer.current); setUndo(null); }} aria-label="Cerrar aviso" className="text-slate-400 hover:text-white shrink-0"><X size={16} /></button>
                </div>
            )}

            <ConfirmDialog
                isOpen={pendingRemoval !== null}
                title="Retirar instructor"
                message={`Se retirará a ${pendingRemoval?.instructor || 'el instructor'} de este bloque. La reducción de carga se reflejará de inmediato en la auditoría.`}
                confirmLabel="Retirar"
                variant="danger"
                onCancel={() => setPendingRemoval(null)}
                onConfirm={confirmRemoveInstructor}
            />
        </div>
    );
};

export default ArchiveManagerPage;
