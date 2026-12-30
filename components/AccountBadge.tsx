import React from 'react';
import { LogOut, ShieldCheck, Settings } from 'lucide-react';
import { useData } from '../context/DataContext';
import { ACTIVE_CYCLE } from '../constants';
import { storeSelectedCycle } from '../services/academicCycles';
import { useAuth } from '../context/AuthContext';

const AccountBadge: React.FC = () => {
    const { profile, user, isSuperuser, signOut } = useAuth();
    const { cycles, hasInitialData } = useData();

    // Cambiar de ciclo recarga la app para no mezclar datos ni filtros del anterior.
    const changeCycle = (id: string) => {
        if (!window.confirm('Se recargará la app para cambiar de ciclo. Los cambios de simulación sin guardar se perderán. ¿Continuar?')) return;
        storeSelectedCycle(id);
        window.location.reload();
    };

    return (
        <div className="fixed bottom-4 right-4 z-50 flex items-center gap-2 bg-white border border-slate-200 shadow-lg rounded-full pl-3 pr-1.5 py-1.5">
            {hasInitialData && (
                <select
                    value={ACTIVE_CYCLE.id}
                    onChange={e => changeCycle(e.target.value)}
                    aria-label="Ciclo académico"
                    title={`Periodos: ${ACTIVE_CYCLE.periodos.join(', ')}`}
                    className="text-[10px] font-black uppercase tracking-widest bg-slate-100 text-slate-700 rounded-full px-2 py-1.5 cursor-pointer"
                >
                    {cycles.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
            )}
            {isSuperuser && (
                <a href="/periods" title="Configurar periodos académicos" aria-label="Configurar periodos académicos" className="p-2 rounded-full text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition-colors">
                    <Settings size={14} />
                </a>
            )}
            {isSuperuser && <ShieldCheck size={14} className="text-blue-600" />}
            <div className="text-right leading-tight">
                <div className="text-[10px] font-black text-slate-700 truncate max-w-[160px]">{profile?.email ?? user?.email}</div>
                <div className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">{isSuperuser ? 'Superusuario' : 'Usuario'}</div>
            </div>
            <button
                onClick={() => signOut()}
                title="Cerrar sesión"
                className="p-2 rounded-full text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
            >
                <LogOut size={14} />
            </button>
        </div>
    );
};

export default AccountBadge;
