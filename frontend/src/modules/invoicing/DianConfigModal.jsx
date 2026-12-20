import React, { useState, useEffect } from 'react';
import api, { withAuthToken } from '../../api/client';
import {
  ShieldCheck,
  X,
  Building2,
  FileKey2,
  KeyRound,
  Mail,
  BookOpen,
  Upload,
  Trash2,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Calculator,
  Save,
  ExternalLink,
} from 'lucide-react';

const DANE_CITIES = [
  { code: '68001', city: 'Bucaramanga', deptCode: '68', dept: 'Santander' },
  { code: '68081', city: 'Barrancabermeja', deptCode: '68', dept: 'Santander' },
  { code: '68276', city: 'Floridablanca', deptCode: '68', dept: 'Santander' },
  { code: '68307', city: 'Girón', deptCode: '68', dept: 'Santander' },
  { code: '68547', city: 'Piedecuesta', deptCode: '68', dept: 'Santander' },
  { code: '11001', city: 'Bogotá D.C.', deptCode: '11', dept: 'Bogotá D.C.' },
  { code: '05001', city: 'Medellín', deptCode: '05', dept: 'Antioquia' },
  { code: '76001', city: 'Cali', deptCode: '76', dept: 'Valle del Cauca' },
  { code: '08001', city: 'Barranquilla', deptCode: '08', dept: 'Atlántico' },
  { code: '54001', city: 'Cúcuta', deptCode: '54', dept: 'Norte de Santander' },
];

export default function DianConfigModal({
  open,
  onClose,
  dianConfig,
  setDianConfig,
  onSaved,
}) {
  const [activeTab, setActiveTab] = useState('company');
  const [saving, setSaving] = useState(false);
  const [testingDian, setTestingDian] = useState(false);
  const [dianTestResult, setDianTestResult] = useState(null);

  // Certificado .p12
  const [certFile, setCertFile] = useState(null);
  const [certPassword, setCertPassword] = useState('');
  const [uploadingCert, setUploadingCert] = useState(false);

  // Logo Empresa PDF
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [logoVersion, setLogoVersion] = useState(Date.now());

  // SMTP Test
  const [testingSmtp, setTestingSmtp] = useState(false);
  const [smtpResult, setSmtpResult] = useState(null);

  // Monitor Set de Pruebas DIAN (8 Facturas + 1 NC + 1 ND)
  const [habProgress, setHabProgress] = useState(null);
  const [showSmtpPass, setShowSmtpPass] = useState(false);

  // Recargar siempre los datos frescos desde la BD al abrir el modal (evita sobrescribir cambios del otro usuario)
  useEffect(() => {
    if (!open) return;
    api
      .get('/invoicing/dian/config')
      .then((res) => {
        if (res.data) {
          setDianConfig(res.data);
          if (onSaved) onSaved(res.data);
        }
      })
      .catch(console.error);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    api
      .get('/invoicing/dian/habilitacion-progress')
      .then((res) => setHabProgress(res.data))
      .catch(() => setHabProgress(null));
  }, [open, dianConfig.operation_mode]);

  if (!open) return null;

  const handleCalculateDv = async () => {
    if (!dianConfig.company_nit) return;
    try {
      const res = await api.get(`/invoicing/dian/calculate-dv/${encodeURIComponent(dianConfig.company_nit)}`);
      setDianConfig((prev) => ({
        ...prev,
        company_nit: res.data.nit,
        company_dv: res.data.dv,
      }));
    } catch (err) {
      console.error(err);
    }
  };

  const handleSelectDaneCity = (cityCode) => {
    const found = DANE_CITIES.find((c) => c.code === cityCode);
    if (found) {
      setDianConfig((prev) => ({
        ...prev,
        company_city_code: found.code,
        company_city_name: found.city,
        company_department_code: found.deptCode,
        company_department_name: found.dept,
      }));
    }
  };

  const handleSave = async (e) => {
    if (e) e.preventDefault();
    try {
      setSaving(true);
      if (activeTab === 'smtp') {
        const res = await api.post('/invoicing/dian/smtp', {
          smtp_host: dianConfig.smtp_host,
          smtp_port: dianConfig.smtp_port,
          smtp_user: dianConfig.smtp_user,
          smtp_password: dianConfig.smtp_password,
          smtp_from_name: dianConfig.smtp_from_name,
          smtp_use_tls: dianConfig.smtp_use_tls,
        });
        setDianConfig(res.data);
        if (onSaved) onSaved(res.data);
        alert('Configuración de Correo SMTP guardada correctamente.');
      } else {
        const res = await api.post('/invoicing/dian/config', dianConfig);
        setDianConfig(res.data);
        if (onSaved) onSaved(res.data);
        alert('Configuración DIAN Software Propio guardada correctamente.');
      }
    } catch (err) {
      alert('Error guardando configuración: ' + (err.response?.data?.detail || err.message));
    } finally {
      setSaving(false);
    }
  };

  const handleTestDian = async () => {
    try {
      setTestingDian(true);
      setDianTestResult(null);
      const res = await api.post('/invoicing/dian/test-connection');
      setDianTestResult(res.data);
    } catch (err) {
      setDianTestResult({ success: false, message: err.response?.data?.detail || err.message });
    } finally {
      setTestingDian(false);
    }
  };

  const handleUploadCert = async () => {
    if (!certFile) {
      alert('Selecciona un archivo .p12 o .pfx primero.');
      return;
    }
    try {
      setUploadingCert(true);
      const formData = new FormData();
      formData.append('file', certFile);
      formData.append('password', certPassword);
      const res = await api.post('/invoicing/dian/upload-certificate', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      if (res.data?.config) {
        setDianConfig(res.data.config);
        if (onSaved) onSaved(res.data.config);
      }
      setCertFile(null);
      setCertPassword('');
      alert(res.data?.message || 'Certificado cargado con éxito.');
    } catch (err) {
      alert('Error validando certificado: ' + (err.response?.data?.detail || err.message));
    } finally {
      setUploadingCert(false);
    }
  };

  const handleDeleteCert = async () => {
    if (!window.confirm('¿Deseas eliminar el certificado digital .p12 guardado?')) return;
    try {
      await api.delete('/invoicing/dian/certificate');
      const res = await api.get('/invoicing/dian/config');
      setDianConfig(res.data);
      if (onSaved) onSaved(res.data);
    } catch (err) {
      alert('Error eliminando certificado: ' + (err.response?.data?.detail || err.message));
    }
  };

  const handleUploadLogo = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setUploadingLogo(true);
      const fd = new FormData();
      fd.append('file', file);
      const res = await api.post('/invoicing/dian/upload-logo', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      if (res.data?.config) {
        setDianConfig(res.data.config);
        if (onSaved) onSaved(res.data.config);
      }
      setLogoVersion(Date.now());
      alert(res.data?.message || 'Logo guardado correctamente.');
    } catch (err) {
      alert('Error subiendo logo: ' + (err.response?.data?.detail || err.message));
    } finally {
      setUploadingLogo(false);
      e.target.value = '';
    }
  };

  const handleDeleteLogo = async () => {
    if (!window.confirm('¿Deseas quitar el logo de las facturas PDF?')) return;
    try {
      await api.delete('/invoicing/dian/logo');
      const res = await api.get('/invoicing/dian/config');
      setDianConfig(res.data);
      if (onSaved) onSaved(res.data);
    } catch (err) {
      alert('Error eliminando logo: ' + (err.response?.data?.detail || err.message));
    }
  };

  const handleTestSmtp = async () => {
    try {
      setTestingSmtp(true);
      setSmtpResult(null);
      const saved = await api.post('/invoicing/dian/smtp', {
        smtp_host: dianConfig.smtp_host,
        smtp_port: dianConfig.smtp_port,
        smtp_user: dianConfig.smtp_user,
        smtp_password: dianConfig.smtp_password,
        smtp_from_name: dianConfig.smtp_from_name,
        smtp_use_tls: dianConfig.smtp_use_tls,
      });
      if (saved.data) {
        setDianConfig(saved.data);
        if (onSaved) onSaved(saved.data);
      }
      const res = await api.post('/invoicing/dian/test-smtp');
      setSmtpResult(res.data);
    } catch (err) {
      setSmtpResult({ success: false, message: err.response?.data?.detail || err.message });
    } finally {
      setTestingSmtp(false);
    }
  };

  const tabs = [
    { id: 'company', label: 'Empresa y Ambiente', icon: Building2 },
    { id: 'resolution', label: 'Resolución y Software DIAN', icon: FileKey2 },
    { id: 'cert', label: 'Certificado .p12', icon: KeyRound },
    { id: 'smtp', label: 'Correo SMTP', icon: Mail },
    { id: 'guide', label: 'Guía Habilitación ($0)', icon: BookOpen },
  ];

  const usedPct =
    dianConfig.resolution_to > dianConfig.resolution_from
      ? Math.min(
          100,
          Math.max(
            0,
            Math.round(
              ((dianConfig.resolution_current - dianConfig.resolution_from) /
                (dianConfig.resolution_to - dianConfig.resolution_from)) *
                100
            )
          )
        )
      : 0;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white rounded-3xl max-w-4xl w-full shadow-2xl border border-slate-200 max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 bg-gradient-to-r from-blue-800 to-indigo-800 text-white shrink-0">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-2xl bg-white/15 flex items-center justify-center">
              <ShieldCheck className="w-6 h-6 text-white" />
            </div>
            <div>
              <h3 className="font-black text-base tracking-tight">
                Facturación Electrónica DIAN · Software Propio
              </h3>
              <p className="text-xs text-blue-100">
                Conexión directa a Web Services DIAN (UBL 2.1 + XAdES-EPES) — Sin mensualidades de Siigo ni intermediarios
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex overflow-x-auto border-b border-slate-200 bg-slate-50 px-4 pt-2 gap-1 shrink-0">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`flex items-center space-x-1.5 px-3.5 py-2.5 text-xs font-bold rounded-t-xl border-b-2 whitespace-nowrap transition cursor-pointer ${
                  active
                    ? 'bg-white text-blue-700 border-blue-700 shadow-2xs'
                    : 'text-slate-600 border-transparent hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Content Body */}
        <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5 text-xs">
          {/* TAB 1: EMPRESA Y AMBIENTE */}
          {activeTab === 'company' && (
            <div className="space-y-5">
              {/* Selector de Ambiente DIAN */}
              <div>
                <label className="block font-extrabold text-slate-700 uppercase tracking-wider text-[11px] mb-2">
                  Modo de Operación DIAN
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {[
                    {
                      id: 'simulation',
                      title: 'Simulación Local',
                      desc: 'Sin certificado .p12. Genera XML UBL 2.1, CUFE real, PDF con QR y Notas para probar todo el flujo.',
                      activeCls: 'border-amber-500 bg-amber-50 text-amber-900 ring-2 ring-amber-500/20',
                    },
                    {
                      id: 'habilitacion',
                      title: 'Habilitación DIAN',
                      desc: 'Transmite al servidor de pruebas DIAN (vpfe-hab.dian.gov.co) usando tu TestSetId y .p12.',
                      activeCls: 'border-blue-600 bg-blue-50 text-blue-900 ring-2 ring-blue-600/20',
                    },
                    {
                      id: 'produccion',
                      title: 'Producción Oficial DIAN',
                      desc: 'Emisión legal en vivo ante DIAN (vpfe.dian.gov.co) con resolución vigente y .p12.',
                      activeCls: 'border-emerald-600 bg-emerald-50 text-emerald-900 ring-2 ring-emerald-600/20',
                    },
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() =>
                        setDianConfig({
                          ...dianConfig,
                          operation_mode: m.id,
                          is_sandbox: m.id !== 'produccion',
                        })
                      }
                      className={`p-3 rounded-2xl border text-left transition cursor-pointer ${
                        (dianConfig.operation_mode || 'simulation') === m.id
                          ? m.activeCls
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <div className="font-black text-xs mb-1">{m.title}</div>
                      <div className="text-[11px] opacity-85 leading-snug">{m.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Datos del Emisor */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">Razón Social / Nombre Legal *</label>
                  <input
                    type="text"
                    required
                    value={dianConfig.company_name || ''}
                    onChange={(e) => setDianConfig({ ...dianConfig, company_name: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold focus:bg-white focus:ring-2 focus:ring-blue-600/30"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Nombre Comercial</label>
                  <input
                    type="text"
                    value={dianConfig.company_trade_name || ''}
                    onChange={(e) => setDianConfig({ ...dianConfig, company_trade_name: e.target.value })}
                    placeholder="Opcional"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-600/30"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">NIT (sin DV) *</label>
                  <div className="flex space-x-1.5">
                    <input
                      type="text"
                      required
                      value={dianConfig.company_nit || ''}
                      onChange={(e) => setDianConfig({ ...dianConfig, company_nit: e.target.value })}
                      className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold focus:bg-white"
                      placeholder="901458921"
                    />
                    <button
                      type="button"
                      onClick={handleCalculateDv}
                      title="Calcular Dígito de Verificación (DV) oficial DIAN"
                      className="px-2.5 py-2 bg-blue-50 text-blue-700 border border-blue-200 rounded-xl hover:bg-blue-100 cursor-pointer flex items-center"
                    >
                      <Calculator className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">DV</label>
                  <input
                    type="text"
                    maxLength={2}
                    value={dianConfig.company_dv || ''}
                    onChange={(e) => setDianConfig({ ...dianConfig, company_dv: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold text-center focus:bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Tipo Organización</label>
                  <select
                    value={dianConfig.company_type_organization || '1'}
                    onChange={(e) => setDianConfig({ ...dianConfig, company_type_organization: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold focus:bg-white"
                  >
                    <option value="1">1 - Persona Jurídica (S.A.S / Ltda)</option>
                    <option value="2">2 - Persona Natural</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Régimen Fiscal</label>
                  <select
                    value={dianConfig.company_type_regime || '48'}
                    onChange={(e) => setDianConfig({ ...dianConfig, company_type_regime: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold focus:bg-white"
                  >
                    <option value="48">48 - Responsable de IVA</option>
                    <option value="49">49 - No Responsable de IVA</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Responsabilidad Tributaria</label>
                  <select
                    value={dianConfig.company_tax_level_code || 'O-48'}
                    onChange={(e) => setDianConfig({ ...dianConfig, company_tax_level_code: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold focus:bg-white"
                  >
                    <option value="O-48">O-48 · Impuesto sobre las ventas (IVA)</option>
                    <option value="R-99-PN">R-99-PN · No aplica / Otros</option>
                    <option value="O-47">O-47 · Régimen Simple de Tributación</option>
                    <option value="O-23">O-23 · Agente de retención IVA</option>
                    <option value="O-15">O-15 · Autorretenedor</option>
                    <option value="O-13">O-13 · Gran contribuyente</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Matrícula Mercantil</label>
                  <input
                    type="text"
                    value={dianConfig.company_merchant_registration || ''}
                    onChange={(e) => setDianConfig({ ...dianConfig, company_merchant_registration: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono focus:bg-white"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">Dirección Fiscal</label>
                  <input
                    type="text"
                    value={dianConfig.company_address || ''}
                    onChange={(e) => setDianConfig({ ...dianConfig, company_address: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Municipio DANE</label>
                  <select
                    value={dianConfig.company_city_code || '68001'}
                    onChange={(e) => handleSelectDaneCity(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold focus:bg-white"
                  >
                    {DANE_CITIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} - {c.city} ({c.dept})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Correo Facturación</label>
                  <input
                    type="email"
                    value={dianConfig.company_email || ''}
                    onChange={(e) => setDianConfig({ ...dianConfig, company_email: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Teléfono</label>
                  <input
                    type="text"
                    value={dianConfig.company_phone || ''}
                    onChange={(e) => setDianConfig({ ...dianConfig, company_phone: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">IVA por Defecto (Ítems Libres)</label>
                  <select
                    value={dianConfig.default_tax_percent ?? 0}
                    onChange={(e) => setDianConfig({ ...dianConfig, default_tax_percent: parseFloat(e.target.value) })}
                    className="w-full px-3 py-2 bg-emerald-50 border border-emerald-200 rounded-xl font-bold text-emerald-900 focus:bg-white"
                  >
                    <option value={0}>0% Sin IVA (Lubricantes / Excluido)</option>
                    <option value={19}>19% IVA General (Filtros / Servicios)</option>
                    <option value={5}>5% IVA Reducido</option>
                  </select>
                </div>
              </div>

              {/* Personalización del PDF estilo Siigo: Logo, Datos Bancarios y Pie Legal */}
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <div className="font-black text-slate-800 uppercase tracking-wider text-[11px]">
                  Diseño de Factura PDF (Logo, Cuentas Bancarias y Leyenda Legal)
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
                  <div className="w-24 h-16 rounded-xl bg-white border border-slate-200 flex items-center justify-center overflow-hidden shrink-0">
                    {dianConfig.has_logo ? (
                      <img
                        src={withAuthToken(`/invoicing/dian/logo?v=${logoVersion}`)}
                        alt="Logo empresa"
                        className="max-w-full max-h-full object-contain p-1"
                      />
                    ) : (
                      <span className="text-[10px] text-slate-400 font-bold text-center px-1">Sin Logo</span>
                    )}
                  </div>
                  <div className="flex-1 space-y-1.5">
                    <div className="font-bold text-slate-700">Logo de tu Empresa (PNG / JPG / WEBP · máx 2 MB)</div>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-bold cursor-pointer">
                        <Upload className="w-3.5 h-3.5" />
                        <span>{uploadingLogo ? 'Subiendo...' : dianConfig.has_logo ? 'Cambiar Logo' : 'Subir Logo'}</span>
                        <input
                          type="file"
                          accept=".png,.jpg,.jpeg,.webp"
                          onChange={handleUploadLogo}
                          disabled={uploadingLogo}
                          className="hidden"
                        />
                      </label>
                      {dianConfig.has_logo && (
                        <button
                          type="button"
                          onClick={handleDeleteLogo}
                          className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg border border-rose-200 bg-white text-rose-700 hover:bg-rose-50 font-bold cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Quitar</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      Información Bancaria / Medios de Pago (sale en el PDF)
                    </label>
                    <textarea
                      rows={3}
                      value={dianConfig.bank_info || ''}
                      onChange={(e) => setDianConfig({ ...dianConfig, bank_info: e.target.value })}
                      placeholder="Ej. Cuenta de Ahorros Bancolombia N° 123-456789-00&#10;Titular: Pedro Ramón Albarracín&#10;Nequi / Daviplata: 315 000 0000"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      Nota Legal / Pie de Factura (opcional)
                    </label>
                    <textarea
                      rows={3}
                      value={dianConfig.invoice_footer_note || ''}
                      onChange={(e) => setDianConfig({ ...dianConfig, invoice_footer_note: e.target.value })}
                      placeholder="Si se deja vacío, el PDF incluye automáticamente la cláusula legal de Factura Título Valor (Art. 774 C.Co. / Ley 1231 de 2008)."
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: RESOLUCIÓN Y SOFTWARE PROPIO DIAN */}
          {activeTab === 'resolution' && (
            <div className="space-y-5">
              {/* Credenciales Software Propio */}
              <div className="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-3">
                <div className="font-black text-indigo-900 text-xs uppercase tracking-wider">
                  Credenciales Software Propio (Portal Habilitación DIAN)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Software ID (UUID)</label>
                    <input
                      type="text"
                      value={dianConfig.software_id || ''}
                      onChange={(e) => setDianConfig({ ...dianConfig, software_id: e.target.value })}
                      placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                      className="w-full px-3 py-2 bg-white border border-indigo-200 rounded-xl font-mono text-[11px]"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Software PIN (5 dígitos)</label>
                    <input
                      type="password"
                      value={dianConfig.software_pin || ''}
                      onChange={(e) => setDianConfig({ ...dianConfig, software_pin: e.target.value })}
                      placeholder="Ej. 12345"
                      className="w-full px-3 py-2 bg-white border border-indigo-200 rounded-xl font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">TestSetId (Solo Habilitación)</label>
                    <input
                      type="text"
                      value={dianConfig.test_set_id || ''}
                      onChange={(e) => setDianConfig({ ...dianConfig, test_set_id: e.target.value })}
                      placeholder="UUID del set de pruebas DIAN"
                      className="w-full px-3 py-2 bg-white border border-indigo-200 rounded-xl font-mono text-[11px]"
                    />
                  </div>
                </div>
              </div>

              {/* Resolución de Facturación Formulario 1876 */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-black text-slate-800 uppercase tracking-wider text-[11px]">
                    Resolución de Numeración DIAN (Formulario 1876)
                  </span>
                  <span className="text-[11px] font-bold text-blue-700">
                    Uso del rango: {usedPct}%
                  </span>
                </div>
                <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all ${usedPct > 85 ? 'bg-rose-500' : 'bg-blue-600'}`}
                    style={{ width: `${usedPct}%` }}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">N° Resolución</label>
                    <input
                      type="text"
                      value={dianConfig.resolution_number || ''}
                      onChange={(e) => setDianConfig({ ...dianConfig, resolution_number: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold focus:bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Fecha Inicio Vigencia</label>
                    <input
                      type="date"
                      value={dianConfig.resolution_date_from || '2026-01-01'}
                      onChange={(e) =>
                        setDianConfig({
                          ...dianConfig,
                          resolution_date: e.target.value,
                          resolution_date_from: e.target.value,
                        })
                      }
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono focus:bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Fecha Fin Vigencia</label>
                    <input
                      type="date"
                      value={dianConfig.resolution_date_to || '2028-01-01'}
                      onChange={(e) => setDianConfig({ ...dianConfig, resolution_date_to: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono focus:bg-white"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Prefijo Autorizado</label>
                    <input
                      type="text"
                      value={dianConfig.resolution_prefix || ''}
                      onChange={(e) => setDianConfig({ ...dianConfig, resolution_prefix: e.target.value.toUpperCase() })}
                      placeholder="SETP o FE"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono font-black uppercase focus:bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Rango Desde</label>
                    <input
                      type="number"
                      value={dianConfig.resolution_from ?? 990000000}
                      onChange={(e) => setDianConfig({ ...dianConfig, resolution_from: parseInt(e.target.value, 10) || 1 })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono focus:bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Rango Hasta</label>
                    <input
                      type="number"
                      value={dianConfig.resolution_to ?? 995000000}
                      onChange={(e) => setDianConfig({ ...dianConfig, resolution_to: parseInt(e.target.value, 10) || 1000 })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono focus:bg-white"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Siguiente Consecutivo Factura</label>
                    <input
                      type="number"
                      value={dianConfig.resolution_current ?? 990000001}
                      onChange={(e) => setDianConfig({ ...dianConfig, resolution_current: parseInt(e.target.value, 10) || 1 })}
                      className="w-full px-3 py-2 bg-blue-50 border border-blue-200 rounded-xl font-mono font-black text-blue-900 focus:bg-white"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-bold text-slate-700 mb-1">Clave Técnica DIAN (ClTec)</label>
                    <input
                      type="text"
                      value={dianConfig.technical_key || ''}
                      onChange={(e) => setDianConfig({ ...dianConfig, technical_key: e.target.value })}
                      placeholder="Clave técnica entregada por la DIAN para el cálculo del CUFE"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono text-[11px] focus:bg-white"
                    />
                  </div>
                </div>
              </div>

              {/* Numeración Notas Crédito y Débito */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Prefijo Nota Crédito</label>
                  <input
                    type="text"
                    value={dianConfig.nc_prefix || 'NC'}
                    onChange={(e) => setDianConfig({ ...dianConfig, nc_prefix: e.target.value.toUpperCase() })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Consecutivo NC</label>
                  <input
                    type="number"
                    value={dianConfig.nc_current ?? 1}
                    onChange={(e) => setDianConfig({ ...dianConfig, nc_current: parseInt(e.target.value, 10) || 1 })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Prefijo Nota Débito</label>
                  <input
                    type="text"
                    value={dianConfig.nd_prefix || 'ND'}
                    onChange={(e) => setDianConfig({ ...dianConfig, nd_prefix: e.target.value.toUpperCase() })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Consecutivo ND</label>
                  <input
                    type="number"
                    value={dianConfig.nd_current ?? 1}
                    onChange={(e) => setDianConfig({ ...dianConfig, nd_current: parseInt(e.target.value, 10) || 1 })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono"
                  />
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: CERTIFICADO DIGITAL .P12 */}
          {activeTab === 'cert' && (
            <div className="space-y-4">
              {dianConfig.has_certificate ? (
                <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center space-x-2 text-emerald-900 font-black">
                      <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                      <span>Certificado Digital Cargado: {dianConfig.cert_filename}</span>
                    </div>
                    <div className="text-[11px] text-emerald-800 font-mono break-all">
                      <b>Titular:</b> {dianConfig.cert_subject}
                    </div>
                    <div className="text-[11px] text-emerald-700">
                      <b>Emisor:</b> {dianConfig.cert_issuer} · <b>Vigencia hasta:</b> {dianConfig.cert_valid_until}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleDeleteCert}
                    className="flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-white border border-rose-200 text-rose-700 hover:bg-rose-50 font-bold cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Eliminar</span>
                  </button>
                </div>
              ) : (
                <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900">
                  <div className="font-black text-xs mb-1">Sin certificado .p12 cargado todavía</div>
                  <p className="text-[11px] leading-relaxed">
                    Mientras estés en <b>Modo Simulación Local</b>, el ERP genera una firma digital XAdES-EPES de prueba automáticamente para que pruebes facturas, notas crédito, XML y PDF con QR. Cuando compres tu certificado de firma digital ante una entidad acreditada por ONAC (GSE, Certicámara, Andes SCD o Camerfirma), súbelo aquí para habilitar Producción DIAN sin pagar mensualidad a Siigo.
                  </p>
                </div>
              )}

              <div className="p-4 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 space-y-3">
                <div className="font-bold text-slate-800">Subir nuevo archivo de certificado (.p12 o .pfx)</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Archivo Certificado (.p12 / .pfx)</label>
                    <input
                      type="file"
                      accept=".p12,.pfx"
                      onChange={(e) => setCertFile(e.target.files?.[0] || null)}
                      className="w-full text-xs file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-blue-600 file:text-white file:font-bold file:cursor-pointer bg-white border border-slate-200 rounded-xl p-1"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Contraseña del Certificado</label>
                    <input
                      type="password"
                      value={certPassword}
                      onChange={(e) => setCertPassword(e.target.value)}
                      placeholder="Contraseña asignada por la certificadora"
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl font-mono"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleUploadCert}
                  disabled={uploadingCert || !certFile}
                  className="inline-flex items-center space-x-2 px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold disabled:opacity-50 cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  <span>{uploadingCert ? 'Validando certificado...' : 'Validar y Guardar Certificado .p12'}</span>
                </button>
              </div>
            </div>
          )}

          {/* TAB 4: CORREO SMTP */}
          {activeTab === 'smtp' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-3 rounded-2xl border border-slate-200">
                <span className="text-[11px] text-slate-600 font-medium">
                  Configura tu correo para enviar automáticamente el <b>.ZIP (PDF + AttachedDocument XML)</b> al cliente igual que Siigo:
                </span>
                <div className="flex items-center space-x-2">
                  <button
                    type="button"
                    onClick={() =>
                      setDianConfig({ ...dianConfig, smtp_host: 'smtp.gmail.com', smtp_port: 587, smtp_use_tls: true })
                    }
                    className="px-2.5 py-1 bg-white border border-slate-300 rounded-lg text-[11px] font-bold hover:bg-blue-50 cursor-pointer"
                  >
                    Preset Gmail
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDianConfig({ ...dianConfig, smtp_host: 'smtp.office365.com', smtp_port: 587, smtp_use_tls: true })
                    }
                    className="px-2.5 py-1 bg-white border border-slate-300 rounded-lg text-[11px] font-bold hover:bg-blue-50 cursor-pointer"
                  >
                    Preset Outlook
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">Servidor SMTP</label>
                  <input
                    type="text"
                    value={dianConfig.smtp_host || ''}
                    onChange={(e) => setDianConfig({ ...dianConfig, smtp_host: e.target.value })}
                    placeholder="smtp.gmail.com"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono focus:bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Puerto</label>
                  <input
                    type="number"
                    value={dianConfig.smtp_port ?? 587}
                    onChange={(e) => setDianConfig({ ...dianConfig, smtp_port: parseInt(e.target.value, 10) || 587 })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Correo Remitente (Usuario)</label>
                  <input
                    type="text"
                    inputMode="email"
                    name="erp_smtp_sender_mailbox"
                    autoComplete="off"
                    spellCheck={false}
                    value={dianConfig.smtp_user || ''}
                    onChange={(e) => setDianConfig({ ...dianConfig, smtp_user: e.target.value })}
                    placeholder="tucorreo@gmail.com"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1 flex items-center justify-between">
                    <span>Contraseña de Aplicación (16 letras)</span>
                    <button
                      type="button"
                      onClick={() => setShowSmtpPass((v) => !v)}
                      className="text-[10px] text-blue-600 hover:underline font-bold cursor-pointer"
                    >
                      {showSmtpPass ? 'Ocultar' : 'Mostrar'}
                    </button>
                  </label>
                  <input
                    type={showSmtpPass ? 'text' : 'password'}
                    name="erp_smtp_app_secret_key"
                    autoComplete="one-time-code"
                    value={dianConfig.smtp_password || ''}
                    onChange={(e) => setDianConfig({ ...dianConfig, smtp_password: e.target.value })}
                    placeholder={
                      dianConfig.has_smtp_password
                        ? 'Clave guardada (pega nueva solo para cambiar)'
                        : 'Pega aquí las 16 letras de Google'
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono focus:bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Nombre Remitente</label>
                  <input
                    type="text"
                    value={dianConfig.smtp_from_name || ''}
                    onChange={(e) => setDianConfig({ ...dianConfig, smtp_from_name: e.target.value })}
                    placeholder={dianConfig.company_name}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-1">
                <label className="flex items-center space-x-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(dianConfig.smtp_use_tls)}
                    onChange={(e) => setDianConfig({ ...dianConfig, smtp_use_tls: e.target.checked })}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <span className="font-semibold text-slate-700">Usar cifrado STARTTLS (recomendado en puerto 587)</span>
                </label>

                <button
                  type="button"
                  onClick={handleTestSmtp}
                  disabled={testingSmtp}
                  className="px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold cursor-pointer flex items-center space-x-1.5"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${testingSmtp ? 'animate-spin' : ''}`} />
                  <span>{testingSmtp ? 'Probando SMTP...' : 'Probar Correo SMTP'}</span>
                </button>
              </div>

              {smtpResult && (
                <div
                  className={`p-3 rounded-xl border text-xs font-semibold ${
                    smtpResult.success
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  {smtpResult.message}
                </div>
              )}
            </div>
          )}

          {/* TAB 5: GUÍA PASO A PASO HABILITACIÓN DIAN SIN SIIGO */}
          {activeTab === 'guide' && (
            <div className="space-y-3">
              {/* Monitor Visual del Set de Pruebas DIAN (8 Facturas + 1 NC + 1 ND) */}
              {habProgress && (
                <div className="p-4 rounded-2xl bg-blue-50/70 border border-blue-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-black text-blue-950 text-xs uppercase tracking-wider">
                        Monitor Set de Pruebas DIAN ({habProgress.tracked_environment === 'habilitacion' ? 'Habilitación En Vivo' : habProgress.tracked_environment === 'produccion' ? 'Producción' : 'Práctica Simulación Local'})
                      </div>
                      <p className="text-[11px] text-blue-800">
                        Requisito estándar DIAN Software Propio: 8 Facturas + 1 Nota Crédito + 1 Nota Débito aceptadas.
                      </p>
                    </div>
                    <span className={`px-3 py-1 rounded-full text-xs font-black ${habProgress.completed ? 'bg-emerald-600 text-white' : 'bg-blue-700 text-white'}`}>
                      {habProgress.percent}% completado
                    </span>
                  </div>

                  <div className="w-full h-2.5 bg-white rounded-full overflow-hidden border border-blue-200">
                    <div
                      className={`h-full transition-all ${habProgress.completed ? 'bg-emerald-600' : 'bg-blue-700'}`}
                      style={{ width: `${habProgress.percent}%` }}
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { label: 'Facturas (01)', data: habProgress.invoices },
                      { label: 'Notas Crédito (91)', data: habProgress.credit_notes },
                      { label: 'Notas Débito (92)', data: habProgress.debit_notes },
                    ].map((box) => {
                      const ok = box.data.done >= box.data.target;
                      return (
                        <div key={box.label} className={`p-2.5 rounded-xl border bg-white text-center ${ok ? 'border-emerald-300' : 'border-slate-200'}`}>
                          <div className="text-[10px] font-bold uppercase text-slate-500">{box.label}</div>
                          <div className={`text-lg font-black mt-0.5 ${ok ? 'text-emerald-700' : 'text-slate-900'}`}>
                            {box.data.done} / {box.data.target}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                    {[
                      { ok: habProgress.requirements?.has_certificate, label: 'Certificado .p12' },
                      { ok: habProgress.requirements?.has_software_credentials, label: 'SoftwareID + PIN' },
                      { ok: habProgress.requirements?.has_test_set_id, label: 'TestSetId' },
                      { ok: habProgress.requirements?.has_resolution, label: 'Resolución DIAN' },
                    ].map((req) => (
                      <span
                        key={req.label}
                        className={`px-2 py-0.5 rounded-lg font-bold border ${
                          req.ok
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-white text-slate-500 border-slate-200'
                        }`}
                      >
                        {req.ok ? '✓' : '○'} {req.label}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-950">
                <div className="font-black text-sm mb-1">
                  Cómo facturar legalmente ante la DIAN sin pagar Siigo ($0 mensualidad)
                </div>
                <p className="text-xs text-emerald-800 leading-relaxed">
                  Tu ERP ya cuenta con el motor oficial <b>UBL 2.1 + Firma XAdES-EPES + SOAP WS-Security</b>. El único requisito legal externo en Colombia es adquirir un <b>Certificado Digital (.p12)</b> anual ante una entidad avalada por ONAC (aprox. $220.000 - $350.000 COP al año por facturación ilimitada).
                </p>
              </div>

              {[
                {
                  step: '1',
                  title: 'Adquirir Certificado de Firma Digital (.p12 / .pfx)',
                  body: 'Solicita un certificado de facturación electrónica (persona natural o jurídica) con Certicámara, GSE, Andes SCD o Camerfirma. Te entregarán un archivo .p12/.pfx y una contraseña.',
                },
                {
                  step: '2',
                  title: 'Registrarte como Facturador con Software Propio en la DIAN',
                  body: 'Ingresa a habilitacion.dian.gov.co con tu RUT/Token DIAN → Registro y Habilitación → Documentos Electrónicos → Factura Electrónica → Selecciona "Software Propio". Registra el nombre de tu ERP y define un PIN de 5 dígitos. La DIAN te entrega de inmediato tu SoftwareID y TestSetId.',
                  link: 'https://habilitacion.dian.gov.co/',
                },
                {
                  step: '3',
                  title: 'Superar el Set de Pruebas (Habilitación DIAN)',
                  body: 'En este modal: sube tu .p12 (pestaña Certificado), pega SoftwareID, PIN y TestSetId (pestaña Resolución), cambia el modo a "Habilitación DIAN" y emite desde el ERP las facturas + 1 Nota Crédito + 1 Nota Débito de prueba con prefijo SETP. Al aprobarse, la DIAN te habilita automáticamente.',
                },
                {
                  step: '4',
                  title: 'Solicitar Resolución de Facturación Electrónica (Form. 1876)',
                  body: 'En MUISCA (muisca.dian.gov.co) solicita la resolución de numeración de Factura Electrónica con tu prefijo (ej. FE, del 1 al 5000). Luego asocia ese prefijo a tu Software Propio en el portal de Facturación Electrónica DIAN para obtener la Clave Técnica definitiva.',
                },
                {
                  step: '5',
                  title: 'Activar Producción Oficial DIAN',
                  body: 'Ingresa tu número de resolución, prefijo, rango, vigencia y Clave Técnica en la pestaña "Resolución y Software DIAN", cambia el modo a "Producción Oficial DIAN" y guarda. ¡Listo! Cada factura se firmará, validará en vivo con la DIAN y generará su PDF con QR y ZIP para el cliente.',
                },
              ].map((s) => (
                <div key={s.step} className="p-3.5 rounded-2xl border border-slate-200 bg-white flex items-start space-x-3">
                  <div className="w-7 h-7 rounded-xl bg-blue-700 text-white font-black flex items-center justify-center shrink-0">
                    {s.step}
                  </div>
                  <div className="space-y-1">
                    <div className="font-black text-slate-900 text-xs flex items-center space-x-2">
                      <span>{s.title}</span>
                      {s.link && (
                        <a
                          href={s.link}
                          target="_blank"
                          rel="noreferrer"
                          className="text-blue-600 hover:underline inline-flex items-center space-x-0.5 text-[11px]"
                        >
                          <span>Abrir portal</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600 leading-relaxed">{s.body}</p>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Resultado del test DIAN */}
          {dianTestResult && (
            <div
              className={`p-3.5 rounded-2xl border space-y-2 ${
                dianTestResult.success
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              <div className="flex items-start space-x-2 font-bold">
                {dianTestResult.success ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                )}
                <span>{dianTestResult.message}</span>
              </div>
              {dianTestResult.checks && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                  {dianTestResult.checks.map((c, idx) => (
                    <div key={idx} className="text-[11px] bg-white/80 rounded-lg px-2.5 py-1.5 border border-slate-200/70">
                      <span className={c.ok ? 'text-emerald-700 font-bold' : 'text-amber-700 font-bold'}>
                        {c.ok ? '✓' : '○'} {c.item}:
                      </span>{' '}
                      <span className="text-slate-600">{c.detail}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </form>

        {/* Footer */}
        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={handleTestDian}
            disabled={testingDian}
            className="flex items-center space-x-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 font-bold text-xs cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${testingDian ? 'animate-spin' : ''}`} />
            <span>{testingDian ? 'Verificando...' : 'Verificar Estado DIAN'}</span>
          </button>

          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 text-slate-600 hover:bg-white font-bold text-xs cursor-pointer"
            >
              Cerrar
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="flex items-center space-x-1.5 px-5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold text-xs shadow-sm cursor-pointer disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'Guardando...' : 'Guardar Configuración'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
