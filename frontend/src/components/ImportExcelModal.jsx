import React, { useState, useRef } from 'react';
import api, { withAuthToken } from '../api/client';
import { X, Upload, FileSpreadsheet, CheckCircle2, AlertCircle, Download } from 'lucide-react';

export default function ImportExcelModal({
  open,
  onClose,
  title,
  description,
  templatePath,
  uploadPath,
  columnsHint,
  onImported,
}) {
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const inputRef = useRef(null);

  if (!open) return null;

  const handleClose = () => {
    setFile(null);
    setResult(null);
    setError('');
    if (inputRef.current) inputRef.current.value = '';
    onClose();
  };

  const handleFileSelect = (e) => {
    const picked = e.target.files?.[0];
    setResult(null);
    setError('');
    if (!picked) {
      setFile(null);
      return;
    }
    const low = picked.name.toLowerCase();
    if (!low.endsWith('.xlsx') && !low.endsWith('.xlsm') && !low.endsWith('.csv')) {
      setError('Selecciona un archivo Excel (.xlsx) o CSV (.csv).');
      setFile(null);
      return;
    }
    setFile(picked);
  };

  const handleImport = async () => {
    if (!file) {
      setError('Selecciona primero un archivo Excel o CSV.');
      return;
    }
    try {
      setUploading(true);
      setError('');
      setResult(null);
      const formData = new FormData();
      formData.append('file', file);
      const res = await api.post(uploadPath, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setResult(res.data);
      if (onImported) onImported(res.data);
    } catch (err) {
      const detail = err.response?.data?.detail;
      setError(typeof detail === 'string' ? detail : 'No se pudo importar el archivo.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="bg-white border border-slate-200 rounded-xl shadow-xl max-w-lg w-full overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">{title}</h3>
              <p className="text-[11px] text-slate-500">{description}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
            aria-label="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          {/* Paso 1: Descargar plantilla */}
          <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-slate-600">
              <div className="font-semibold text-slate-800">Plantilla recomendada</div>
              <div className="text-[11px] text-slate-500">{columnsHint}</div>
            </div>
            <a
              href={withAuthToken(templatePath)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 font-semibold transition"
            >
              <Download className="w-3.5 h-3.5 text-emerald-700" />
              <span>Descargar Excel</span>
            </a>
          </div>

          {/* Paso 2: Elegir archivo */}
          <div>
            <label
              htmlFor="excel-import-input"
              className="flex flex-col items-center justify-center gap-2 p-6 border-2 border-dashed border-slate-300 hover:border-blue-500 rounded-lg bg-slate-50/60 hover:bg-blue-50/30 transition cursor-pointer text-center"
            >
              <Upload className="w-6 h-6 text-slate-400" />
              {file ? (
                <div>
                  <span className="font-semibold text-slate-900">{file.name}</span>
                  <span className="block text-[11px] text-slate-500 mt-0.5">
                    {(file.size / 1024).toFixed(1)} KB listo para importar
                  </span>
                </div>
              ) : (
                <div>
                  <span className="font-semibold text-slate-700">Selecciona tu archivo .xlsx o .csv</span>
                  <span className="block text-[11px] text-slate-500 mt-0.5">
                    Compatible con exportaciones de Siigo, Alegra u hojas propias
                  </span>
                </div>
              )}
              <input
                ref={inputRef}
                id="excel-import-input"
                type="file"
                accept=".xlsx,.xlsm,.csv"
                onChange={handleFileSelect}
                className="hidden"
              />
            </label>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {result && (
            <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 space-y-2">
              <div className="flex items-center gap-2 font-bold">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>Importación completada ({result.total_rows} filas)</span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
                <div className="bg-white rounded-md border border-emerald-200/80 py-1.5">
                  <div className="text-base font-bold text-emerald-700">{result.created}</div>
                  <div className="text-[10px] text-slate-500">Creados</div>
                </div>
                <div className="bg-white rounded-md border border-emerald-200/80 py-1.5">
                  <div className="text-base font-bold text-blue-700">{result.updated}</div>
                  <div className="text-[10px] text-slate-500">Actualizados</div>
                </div>
                <div className="bg-white rounded-md border border-emerald-200/80 py-1.5">
                  <div className="text-base font-bold text-slate-600">{result.skipped}</div>
                  <div className="text-[10px] text-slate-500">Omitidos</div>
                </div>
              </div>
              {result.errors?.length > 0 && (
                <ul className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-md p-2 space-y-0.5 max-h-24 overflow-y-auto">
                  {result.errors.map((errLine, idx) => (
                    <li key={idx}>• {errLine}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
          <button
            type="button"
            onClick={handleClose}
            className="px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer"
          >
            {result ? 'Cerrar' : 'Cancelar'}
          </button>
          {!result && (
            <button
              type="button"
              onClick={handleImport}
              disabled={!file || uploading}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{uploading ? 'Importando...' : 'Importar ahora'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
