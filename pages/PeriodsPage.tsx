import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Plus, Trash2, Save } from 'lucide-react';
import { useData } from '../context/DataContext';
import { useAuth } from '../context/AuthContext';
import { AcademicCycle } from '../services/academicCycles';

type Draft = Omit<AcademicCycle, 'periodos'> & { periodos: string };

const toDraft = (c: AcademicCycle): Draft => ({ ...c, periodos: c.periodos.join(', ') });
const splitPeriodos = (text: string) => text.split(/[\s,;]+/).filter(Boolean);

/** Devuelve el primer problema encontrado, o null si todo se puede guardar. */
const validate = (cycles: AcademicCycle[]): string | null => {
    if (cycles.length === 0) return 'Debe quedar al menos un ciclo.';
    const names = new Set<string>();
    const periodos = new Set<string>();
    for (const c of cycles) {
        const name = c.name.trim();
        if (!name) return 'Todos los ciclos necesitan un nombre.';
        if (names.has(name)) return `El nombre "${name}" está repetido.`;
        names.add(name);
        if (c.periodos.length === 0) return `${name}: indica al menos un periodo.`;
        for (const p of c.periodos) {
            if (!/^\d{6}$/.test(p)) return `${name}: "${p}" no es un periodo de 6 dígitos.`;
            if (periodos.has(p)) return `El periodo ${p} está en más de un ciclo o repetido.`;
            periodos.add(p);
        }
        if (!c.start || !c.end || !c.taskCutoff) return `${name}: completa las tres fechas.`;
        if (c.start >= c.end) return `${name}: la fecha de inicio debe ser anterior a la de fin.`;
        if (c.taskCutoff < c.start || c.taskCutoff > c.end) return `${name}: el corte de tareas debe estar entre el inicio y el fin.`;
    }
    return null;
};

const inputClass = 'w-full px-3 py-2 bg-slate-100 rounded-xl text-sm font-bold focus:outline-none focus:ring-2 focus:ring-blue-600';

const PeriodsPage: React.FC = () => {
    const { cycles, saveCycles, notify } = useData();
    const { isSuperuser } = useAuth();
    const navigate = useNavigate();
    const [drafts, setDrafts] = useState<Draft[]>(() => cycles.map(toDraft));
    const [isSaving, setIsSaving] = useState(false);

    const update = (id: string, field: keyof Draft, value: string) =>
        setDrafts(prev => prev.map(d => d.id === id ? { ...d, [field]: value } : d));

    const addCycle = () => setDrafts(prev => [...prev, { id: `ciclo-${Date.now()}`, name: '', periodos: '', start: '', end: '', taskCutoff: '' }]);

    const handleSave = async () => {
        const next: AcademicCycle[] = drafts.map(d => ({ ...d, name: d.name.trim(), periodos: splitPeriodos(d.periodos) }));
        const problem = validate(next);
        if (problem) { notify(problem, 'error'); return; }
        setIsSaving(true);
        try {
            await saveCycles(next);
            // Recarga completa: así todas las pantallas toman los periodos y fechas nuevos.
            window.location.assign('/');
        } catch (e: any) {
            notify('No se pudo guardar: ' + e.message, 'error');
            setIsSaving(false);
        }
    };

    if (!isSuperuser) {
        return <div className="min-h-screen flex items-center justify-center p-10 text-slate-500 font-bold">Solo un superusuario puede configurar los periodos.</div>;
    }

    const field = (d: Draft, key: keyof Draft, label: string, type = 'text', placeholder = '') => (
        <label className="block">
            <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">{label}</span>
            <input type={type} value={d[key]} placeholder={placeholder} onChange={e => update(d.id, key, e.target.value)} className={inputClass} />
        </label>
    );

    return (
        <div className="min-h-screen bg-slate-50 p-4 sm:p-10 pb-24">
            <div className="max-w-4xl mx-auto space-y-6">
                <button onClick={() => navigate('/')} className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-slate-500 hover:text-slate-900">
                    <ArrowLeft size={14} /> Volver
                </button>
                <div>
                    <h1 className="text-3xl font-black text-slate-900 tracking-tighter">Periodos académicos</h1>
                    <p className="text-sm text-slate-500 font-medium">Cada ciclo agrupa los periodos que se ven juntos. El primero de la lista es el principal: con él se guardan las tareas creadas en la app. Los cambios afectan a todos los usuarios.</p>
                </div>

                {drafts.map(d => (
                    <div key={d.id} className="bg-white rounded-3xl border border-slate-100 shadow-sm p-6 space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            {field(d, 'name', 'Nombre del ciclo', 'text', '2027-II')}
                            {field(d, 'periodos', 'Periodos (separados por coma)', 'text', '202720, 202732')}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                            {field(d, 'start', 'Inicio', 'date')}
                            {field(d, 'end', 'Fin (fecha máxima)', 'date')}
                            {field(d, 'taskCutoff', 'Corte de tareas', 'date')}
                        </div>
                        <button onClick={() => setDrafts(prev => prev.filter(x => x.id !== d.id))} className="flex items-center gap-1 text-xs font-bold text-rose-500 hover:text-rose-700">
                            <Trash2 size={14} /> Quitar ciclo (no borra horarios)
                        </button>
                    </div>
                ))}

                <div className="flex flex-wrap gap-3">
                    <button onClick={addCycle} className="flex items-center gap-2 px-5 py-3 bg-white border border-slate-200 rounded-2xl text-xs font-black uppercase tracking-widest text-slate-700">
                        <Plus size={14} /> Agregar ciclo
                    </button>
                    <button onClick={handleSave} disabled={isSaving} className="flex items-center gap-2 px-5 py-3 bg-slate-900 text-white rounded-2xl text-xs font-black uppercase tracking-widest disabled:opacity-50">
                        <Save size={14} /> {isSaving ? 'Guardando...' : 'Guardar cambios'}
                    </button>
                </div>
            </div>
        </div>
    );
};

export default PeriodsPage;
