import React, { useState, useEffect, useMemo } from 'react';
import api, { withAuthToken, getCached } from '../../api/client';
import ControlPanel from '../../components/ControlPanel';
import { formatCOP } from '../../utils/format';
import { getPresentationBadge } from '../inventory/InventoryView';
import DianConfigModal from './DianConfigModal';
import InvoiceCreateModal from './InvoiceCreateModal';
import CreditDebitNoteModal from './CreditDebitNoteModal';
import PurchaseCreateModal from './PurchaseCreateModal';
import ReceivablesPanel from './ReceivablesPanel';
import useAutoSync from '../../hooks/useAutoSync';
import DateFilterBar, {
  DEFAULT_DATE_FILTER,
  matchesDateFilter,
  getDateFilterLabel,
  getDateFilterRange,
} from '../../components/DateFilterBar';
import {
  CreditCard,
  ArrowLeft,
  X,
  ShieldCheck,
  Send,
  ExternalLink,
  Copy,
  Check,
  FileCode,
  FileText,
  FileArchive,
  Mail,
  Plus,
  Trash2,
  RefreshCw,
  FileMinus2,
  FilePlus2,
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Info,
  Printer,
  PackagePlus,
  ChevronDown,
} from 'lucide-react';

const MODE_BADGES = {
  simulation: {
    label: 'Simulación Local DIAN',
    cls: 'bg-amber-50 text-amber-800 border-amber-300',
  },
  habilitacion: {
    label: 'Habilitación DIAN',
    cls: 'bg-blue-50 text-blue-800 border-blue-300',
  },
  produccion: {
    label: 'Producción Oficial DIAN',
    cls: 'bg-emerald-50 text-emerald-800 border-emerald-300',
  },
};

function getDocMeta(moveType) {
  if (moveType === 'out_refund') {
    return {
      short: 'Nota crédito',
      full: 'Nota Crédito Electrónica (91)',
      badge: 'bg-slate-50 text-slate-700 border-slate-200',
      codeLabel: 'CUDE',
    };
  }
  if (moveType === 'out_debit') {
    return {
      short: 'Nota débito',
      full: 'Nota Débito Electrónica (92)',
      badge: 'bg-slate-50 text-slate-700 border-slate-200',
      codeLabel: 'CUDE',
    };
  }
  if (moveType === 'in_invoice') {
    return {
      short: 'Compra prov.',
      full: 'Factura de Compra a Proveedor (CxP)',
      badge: 'bg-white text-slate-600 border-slate-200',
      codeLabel: 'REF',
    };
  }
  return {
    short: 'Factura',
    full: 'Factura Electrónica de Venta (01)',
    badge: 'bg-[#f0f7f9] text-[#0f5f73] border-[#c4dce2]',
    codeLabel: 'CUFE',
  };
}

function MiniSparkline({ data = [], color = '#0f5f73', id = 'sp' }) {
  const values = data.length >= 2 ? data : [0, 0, ...(data || [])];
  const width = 92;
  const height = 28;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const range = Math.max(max - min, 1);
  const pts = values.map((v, i) => {
    const x = (i / Math.max(values.length - 1, 1)) * width;
    const y = height - 4 - ((v - min) / range) * (height - 8);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const linePath = `M ${pts.join(' L ')}`;
  const areaPath = `${linePath} L ${width},${height} L 0,${height} Z`;
  const gradId = `spark-${id}`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-[92px] h-[28px] shrink-0 overflow-visible"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.22" />
          <stop offset="100%" stopColor={color} stopOpacity="0.0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradId})`} />
      <path
        d={linePath}
        fill="none"
        stroke={color}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function EmptyInvoicesIllustration() {
  return (
    <svg viewBox="0 0 120 88" className="w-28 h-20 mx-auto" fill="none" aria-hidden="true">
      <rect x="22" y="14" width="60" height="62" rx="8" fill="#F1F5F9" stroke="#CBD5E1" strokeWidth="1.5" />
      <rect x="34" y="8" width="60" height="66" rx="8" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1.5" />
      <rect x="44" y="20" width="24" height="6" rx="3" fill="#DBEAFE" />
      <rect x="44" y="32" width="40" height="4" rx="2" fill="#E2E8F0" />
      <rect x="44" y="41" width="32" height="4" rx="2" fill="#E2E8F0" />
      <rect x="44" y="50" width="36" height="4" rx="2" fill="#E2E8F0" />
      <circle cx="88" cy="60" r="14" fill="#ECFDF5" stroke="#10B981" strokeWidth="1.5" />
      <path d="M82.5 60L86.2 63.7L93.8 56.1" stroke="#059669" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function buildSparkSeries(items, valueFn) {
  const buckets = new Map();
  items.forEach((inv) => {
    const key = (inv.invoice_date || '').slice(0, 7) || 's/f';
    buckets.set(key, (buckets.get(key) || 0) + valueFn(inv));
  });
  const sorted = Array.from(buckets.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  const vals = sorted.slice(-6).map(([, v]) => v);
  if (vals.length === 0) return [0, 0, 0];
  if (vals.length === 1) return [0, vals[0]];
  return vals;
}

function getPaymentProgress(inv) {
  if (inv.move_type === 'out_refund') {
    return { percent: 100, label: 'Aplicada', barCls: 'bg-purple-500', textCls: 'text-purple-700' };
  }
  const total = Number(inv.amount_total || 0);
  const residual = Number(inv.amount_residual ?? total);
  const paid = Math.max(0, total - residual);
  const percent = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;

  if (inv.payment_state === 'paid' || percent >= 100) {
    return { percent: 100, label: 'Pagada', barCls: 'bg-emerald-500', textCls: 'text-emerald-700' };
  }
  if (inv.payment_state === 'partial' || percent > 0) {
    return { percent, label: `Parcial (${percent}%)`, barCls: 'bg-amber-500', textCls: 'text-amber-800' };
  }
  return { percent: 0, label: 'Sin pagar', barCls: 'bg-rose-500', textCls: 'text-rose-700' };
}

function getDianStatusBadge(inv) {
  const st = inv.dian_stamp?.status;
  if (st === 'accepted') {
    const env = inv.dian_stamp?.environment;
    const tooltip =
      env === 'produccion'
        ? 'Aceptada en Producción DIAN'
        : env === 'habilitacion'
        ? 'Aceptada en Habilitación DIAN'
        : 'Aceptada en Simulación Local';
    return {
      label: 'Aceptada ✓',
      cls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      tooltip,
    };
  }
  if (st === 'rejected') {
    return {
      label: 'Rechazada ✕',
      cls: 'bg-rose-50 text-rose-700 border-rose-200',
      tooltip: inv.dian_stamp?.dian_status_message || 'Rechazada por la DIAN',
    };
  }
  return {
    label: 'Pendiente ○',
    cls: 'bg-orange-50 text-orange-800 border-orange-200',
    tooltip: inv.state === 'posted' ? 'Lista para enviar a la DIAN' : 'En borrador — pendiente de emitir',
  };
}

function getDaysOverdue(inv) {
  if (!inv || inv.state !== 'posted' || inv.payment_state === 'paid' || inv.move_type === 'out_refund') return 0;
  const dueStr = inv.invoice_date_due || inv.invoice_date;
  if (!dueStr) return 0;
  const due = new Date(`${dueStr}T00:00:00`);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.floor((today - due) / (1000 * 60 * 60 * 24));
  return diff > 0 ? diff : 0;
}

export default function InvoicingView({ subView = 'invoices', defaultInvoiceId = null, onHome }) {
  const [section, setSection] = useState(subView || 'invoices'); // invoices | receivables | purchases
  const [invoices, setInvoices] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState('all'); // all, out_invoice, out_refund, out_debit
  const [statusChipFilter, setStatusChipFilter] = useState('all'); // all | emitted | receivable | overdue | rejected
  const [dateFilter, setDateFilter] = useState(DEFAULT_DATE_FILTER);
  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [copiedRowId, setCopiedRowId] = useState(null);
  const [emailTargetInvoice, setEmailTargetInvoice] = useState(null);
  const [noteOriginInvoice, setNoteOriginInvoice] = useState(null);

  // Modales
  const [dianModalOpen, setDianModalOpen] = useState(false);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [purchaseModalOpen, setPurchaseModalOpen] = useState(false);
  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);

  // Reporte Contador (Excel / CSV)
  const todayIso = new Date().toISOString().split('T')[0];
  const firstOfMonthIso = `${todayIso.slice(0, 8)}01`;
  const [exportRange, setExportRange] = useState({
    date_from: firstOfMonthIso,
    date_to: todayIso,
    move_type: 'all',
  });

  // Validador Fiscal Pre-DIAN y menú Imprimir
  const [preflight, setPreflight] = useState(null);
  const [printMenuOpen, setPrintMenuOpen] = useState(false);

  // Payment modal state
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentForm, setPaymentForm] = useState({
    amount: 0,
    payment_method: 'transfer',
    memo: '',
  });

  // Email modal state
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [emailForm, setEmailForm] = useState({ recipient_email: '', custom_message: '' });
  const [sendingEmail, setSendingEmail] = useState(false);

  // DIAN Config & Actions
  const [dianConfig, setDianConfig] = useState({
    provider: 'dian_direct',
    operation_mode: 'simulation',
    is_sandbox: true,
    company_nit: '901458921',
    company_dv: '3',
    company_name: 'Pedro Ramón Albarracín - Lubricantes & Filtros',
    resolution_prefix: 'SETP',
    resolution_from: 990000000,
    resolution_to: 995000000,
    resolution_current: 990000001,
    has_certificate: false,
  });
  const [emittingDian, setEmittingDian] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [copiedCufe, setCopiedCufe] = useState(false);

  // Filtros en línea por columna (Facturas)
  const [colDocFilter, setColDocFilter] = useState('');
  const [colClientFilter, setColClientFilter] = useState('');
  const [colDianFilter, setColDianFilter] = useState('all'); // all | accepted | pending | rejected

  useEffect(() => {
    setSection(subView || 'invoices');
    setSelectedInvoice(null);
  }, [subView]);

  useEffect(() => {
    fetchInvoices(false);
    fetchPurchases();
    fetchDianConfig();
  }, []);

  useAutoSync(
    async () => {
      await Promise.all([fetchInvoices(true), fetchPurchases()]);
      if (!dianModalOpen) {
        await fetchDianConfig();
      }
      if (selectedInvoice?.id) {
        try {
          const res = await api.get(`/invoicing/${selectedInvoice.id}`);
          setSelectedInvoice(res.data);
        } catch {}
      }
    },
    { intervalMs: 12000 }
  );

  useEffect(() => {
    if (defaultInvoiceId) {
      handleSelectInvoice(defaultInvoiceId);
    }
  }, [defaultInvoiceId]);

  const fetchDianConfig = async () => {
    const cached = getCached('/invoicing/dian/config');
    if (cached) setDianConfig(cached);
    try {
      const res = await api.get('/invoicing/dian/config');
      if (res.data) setDianConfig(res.data);
    } catch (err) {
      console.error(err);
    }
  };

  const fetchInvoices = async (silent = false) => {
    const cached = getCached('/invoicing/', { move_type: 'all' });
    if (Array.isArray(cached) && !silent) {
      setInvoices(cached);
      setLoading(false);
    }
    try {
      if (!silent && !Array.isArray(cached)) setLoading(true);
      const res = await api.get('/invoicing/', { params: { move_type: 'all' } });
      setInvoices(res.data || []);
      if (!silent) {
        window.dispatchEvent(new Event('erp:invoices-updated'));
      }
    } catch (err) {
      console.error(err);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const fetchPurchases = async () => {
    const cached = getCached('/invoicing/', { move_type: 'in_invoice' });
    if (Array.isArray(cached)) setPurchases(cached);
    try {
      const res = await api.get('/invoicing/', { params: { move_type: 'in_invoice' } });
      setPurchases(res.data || []);
    } catch (err) {
      console.error(err);
    }
  };

  const fetchPreflight = async (invId) => {
    try {
      const res = await api.get(`/invoicing/${invId}/preflight`);
      setPreflight(res.data);
    } catch {
      setPreflight(null);
    }
  };

  const handleSelectInvoice = async (invId) => {
    try {
      setPreflight(null);
      const res = await api.get(`/invoicing/${invId}`);
      setSelectedInvoice(res.data);
      if (res.data.move_type !== 'in_invoice' && (!res.data.dian_stamp || res.data.dian_stamp.status !== 'accepted')) {
        fetchPreflight(invId);
      }
    } catch {
      alert('Error al cargar el documento');
    }
  };

  const handleDownloadAccountingReport = (fmt = 'xlsx') => {
    const params = new URLSearchParams();
    params.set('format', fmt);
    if (exportRange.date_from) params.set('date_from', exportRange.date_from);
    if (exportRange.date_to) params.set('date_to', exportRange.date_to);
    if (exportRange.move_type) params.set('move_type', exportRange.move_type);
    window.open(withAuthToken(`/invoicing/reports/export?${params.toString()}`), '_blank');
  };

  const applyExportPreset = (preset) => {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    if (preset === 'this_month') {
      setExportRange((prev) => ({ ...prev, date_from: fmt(new Date(now.getFullYear(), now.getMonth(), 1)), date_to: fmt(now) }));
    } else if (preset === 'last_month') {
      const first = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const last = new Date(now.getFullYear(), now.getMonth(), 0);
      setExportRange((prev) => ({ ...prev, date_from: fmt(first), date_to: fmt(last) }));
    } else if (preset === 'this_year') {
      setExportRange((prev) => ({ ...prev, date_from: `${now.getFullYear()}-01-01`, date_to: fmt(now) }));
    } else {
      setExportRange((prev) => ({ ...prev, date_from: '', date_to: '' }));
    }
  };

  const handlePostInvoice = async () => {
    if (!selectedInvoice) return;
    try {
      const res = await api.post(`/invoicing/${selectedInvoice.id}/post`);
      setSelectedInvoice(res.data);
      if (res.data.move_type !== 'in_invoice') fetchPreflight(selectedInvoice.id);
      fetchInvoices();
      fetchPurchases();
    } catch (err) {
      alert('Error al publicar: ' + (err.response?.data?.detail || err.message));
    }
  };

  const handleEmitDian = async (invId) => {
    try {
      setEmittingDian(true);
      const res = await api.post(`/invoicing/${invId}/emit-dian`);
      const updated = await api.get(`/invoicing/${invId}`);
      setSelectedInvoice(updated.data);
      setPreflight(null);
      fetchInvoices();
      fetchDianConfig();
      const stamp = res.data;
      const statusLabel = stamp.status === 'accepted' ? 'aceptado' : stamp.status;
      alert(
        `Documento electrónico ${statusLabel} (${stamp.environment?.toUpperCase() || 'DIAN'})\n` +
          `Consecutivo DIAN: ${stamp.dian_number}\n` +
          `CUFE/CUDE: ${stamp.cufe?.substring(0, 36)}...\n` +
          `${stamp.dian_status_message || ''}`
      );
    } catch (err) {
      alert('Error al emitir a la DIAN: ' + (err.response?.data?.detail || err.message));
    } finally {
      setEmittingDian(false);
    }
  };

  const handleCheckDianStatus = async (invId) => {
    try {
      setCheckingStatus(true);
      const res = await api.post(`/invoicing/${invId}/dian-status`);
      const updated = await api.get(`/invoicing/${invId}`);
      setSelectedInvoice(updated.data);
      fetchInvoices();
      alert(`Estado DIAN (Cód. ${res.data.dian_status_code || '00'}): ${res.data.message}`);
    } catch (err) {
      alert('Error consultando estado DIAN: ' + (err.response?.data?.detail || err.message));
    } finally {
      setCheckingStatus(false);
    }
  };

  const handleCopyCufe = (cufe) => {
    navigator.clipboard.writeText(cufe);
    setCopiedCufe(true);
    setTimeout(() => setCopiedCufe(false), 2000);
  };

  const handleDeleteInvoice = async (invId) => {
    if (
      !window.confirm(
        '¿Estás seguro de eliminar este documento? Si proviene de un pedido de venta, su estado de facturación se restablecerá.'
      )
    ) {
      return;
    }
    try {
      await api.delete(`/invoicing/${invId}`);
      if (selectedInvoice && selectedInvoice.id === invId) {
        setSelectedInvoice(null);
      }
      fetchInvoices();
      fetchPurchases();
    } catch (err) {
      alert('Error eliminando documento: ' + (err.response?.data?.detail || err.message));
    }
  };

  const handleOpenPaymentModal = () => {
    if (!selectedInvoice) return;
    setPaymentForm({
      amount: selectedInvoice.amount_residual,
      payment_method: 'transfer',
      memo: `Cobro de ${selectedInvoice.dian_stamp?.dian_number || selectedInvoice.name}`,
    });
    setPaymentModalOpen(true);
  };

  const handleRegisterPayment = async (e) => {
    e.preventDefault();
    if (!selectedInvoice) return;
    try {
      await api.post(`/invoicing/${selectedInvoice.id}/payments`, paymentForm);
      setPaymentModalOpen(false);
      const updated = await api.get(`/invoicing/${selectedInvoice.id}`);
      setSelectedInvoice(updated.data);
      fetchInvoices();
      fetchPurchases();
    } catch (err) {
      alert('Error al registrar el pago: ' + (err.response?.data?.detail || err.message));
    }
  };

  const handleCopyRowCufe = (e, inv) => {
    e.stopPropagation();
    const cufe = inv.dian_stamp?.cufe;
    if (!cufe) return;
    navigator.clipboard.writeText(cufe);
    setCopiedRowId(inv.id);
    setTimeout(() => setCopiedRowId(null), 1800);
  };

  const handleOpenEmailModal = (targetInv = null) => {
    const inv = targetInv || selectedInvoice;
    if (!inv) return;
    setEmailTargetInvoice(inv);
    setEmailForm({
      recipient_email: inv.partner?.email || '',
      custom_message: '',
    });
    setEmailModalOpen(true);
  };

  const handleOpenNoteModal = (targetInv = null) => {
    const inv = targetInv || selectedInvoice;
    if (!inv) return;
    setNoteOriginInvoice(inv);
    setNoteModalOpen(true);
  };

  const handleSendEmail = async (e) => {
    e.preventDefault();
    const target = emailTargetInvoice || selectedInvoice;
    if (!target) return;
    try {
      setSendingEmail(true);
      const res = await api.post(`/invoicing/${target.id}/send-email`, emailForm);
      setEmailModalOpen(false);
      setEmailTargetInvoice(null);
      if (selectedInvoice && selectedInvoice.id === target.id) {
        const updated = await api.get(`/invoicing/${target.id}`);
        setSelectedInvoice(updated.data);
      }
      alert(res.data?.message || 'Factura enviada por correo exitosamente.');
    } catch (err) {
      alert('Error enviando correo: ' + (err.response?.data?.detail || err.message));
    } finally {
      setSendingEmail(false);
    }
  };

  const invoicesByDate = useMemo(() => {
    return invoices.filter((inv) => matchesDateFilter(inv.invoice_date, dateFilter));
  }, [invoices, dateFilter]);

  const chipCounts = useMemo(() => {
    const emitted = invoicesByDate.filter((i) => i.dian_stamp?.status === 'accepted').length;
    const receivable = invoicesByDate.filter(
      (i) => i.move_type !== 'out_refund' && i.state === 'posted' && i.payment_state !== 'paid' && Number(i.amount_residual || 0) > 0.01
    ).length;
    const overdue = invoicesByDate.filter((i) => getDaysOverdue(i) > 0).length;
    const rejected = invoicesByDate.filter((i) => i.dian_stamp?.status === 'rejected').length;
    return {
      all: invoicesByDate.length,
      emitted,
      receivable,
      overdue,
      rejected,
    };
  }, [invoicesByDate]);

  const filteredInvoices = useMemo(() => {
    return invoicesByDate.filter((inv) => {
      if (typeFilter !== 'all' && inv.move_type !== typeFilter) return false;
      if (statusChipFilter === 'emitted' && inv.dian_stamp?.status !== 'accepted') return false;
      if (
        statusChipFilter === 'receivable' &&
        !(
          inv.move_type !== 'out_refund' &&
          inv.state === 'posted' &&
          inv.payment_state !== 'paid' &&
          Number(inv.amount_residual || 0) > 0.01
        )
      ) {
        return false;
      }
      if (statusChipFilter === 'overdue' && getDaysOverdue(inv) <= 0) return false;
      if (statusChipFilter === 'rejected' && inv.dian_stamp?.status !== 'rejected') return false;

      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        const match =
          inv.name?.toLowerCase().includes(q) ||
          inv.dian_stamp?.dian_number?.toLowerCase().includes(q) ||
          inv.dian_stamp?.cufe?.toLowerCase().includes(q) ||
          inv.partner?.name?.toLowerCase().includes(q) ||
          inv.partner?.vat?.toLowerCase().includes(q);
        if (!match) return false;
      }
      if (colDocFilter.trim()) {
        const q = colDocFilter.toLowerCase();
        const matchDoc =
          inv.name?.toLowerCase().includes(q) ||
          inv.dian_stamp?.dian_number?.toLowerCase().includes(q) ||
          inv.dian_stamp?.cufe?.toLowerCase().includes(q);
        if (!matchDoc) return false;
      }
      if (colClientFilter.trim()) {
        const q = colClientFilter.toLowerCase();
        const matchClient =
          inv.partner?.name?.toLowerCase().includes(q) ||
          inv.partner?.vat?.toLowerCase().includes(q);
        if (!matchClient) return false;
      }
      if (colDianFilter === 'accepted' && inv.dian_stamp?.status !== 'accepted') return false;
      if (colDianFilter === 'rejected' && inv.dian_stamp?.status !== 'rejected') return false;
      if (colDianFilter === 'pending' && (inv.dian_stamp?.status === 'accepted' || inv.dian_stamp?.status === 'rejected')) return false;
      return true;
    });
  }, [invoicesByDate, typeFilter, statusChipFilter, searchTerm, colDocFilter, colClientFilter, colDianFilter]);

  const kpis = useMemo(() => {
    const onlySales = invoicesByDate.filter((i) => i.move_type === 'out_invoice');
    const totalBilled = onlySales.reduce((acc, i) => acc + Number(i.amount_total || 0), 0);
    const totalTax = onlySales.reduce((acc, i) => acc + Number(i.amount_tax || 0), 0);
    const receivableDocs = invoicesByDate.filter(
      (i) => i.move_type !== 'out_refund' && i.state === 'posted' && i.payment_state !== 'paid' && Number(i.amount_residual || 0) > 0.01
    );
    const totalPending = receivableDocs.reduce((acc, i) => acc + Number(i.amount_residual || 0), 0);
    const overdueDocs = receivableDocs.filter((i) => getDaysOverdue(i) > 0);
    const totalOverdue = overdueDocs.reduce((acc, i) => acc + Number(i.amount_residual || 0), 0);
    const pendingDianDocs = invoicesByDate.filter((i) => i.dian_stamp?.status !== 'accepted');
    const pendingDianCount = pendingDianDocs.length;
    const rejectedDianCount = invoicesByDate.filter((i) => i.dian_stamp?.status === 'rejected').length;

    return {
      totalBilled,
      totalTax,
      totalPending,
      receivableCount: receivableDocs.length,
      totalOverdue,
      overdueCount: overdueDocs.length,
      pendingDianCount,
      rejectedDianCount,
      salesCount: onlySales.length,
      sparkBilled: buildSparkSeries(onlySales, (i) => Number(i.amount_total || 0)),
      sparkPending: buildSparkSeries(receivableDocs, (i) => Number(i.amount_residual || 0)),
      sparkOverdue: buildSparkSeries(overdueDocs, (i) => Number(i.amount_residual || 0)),
      sparkDian: buildSparkSeries(pendingDianDocs, () => 1),
    };
  }, [invoicesByDate]);

  const handleOpenExportForCurrentFilter = () => {
    if (dateFilter.mode !== 'all') {
      const range = getDateFilterRange(dateFilter);
      setExportRange((prev) => ({
        ...prev,
        date_from: range.date_from,
        date_to: range.date_to,
        move_type: typeFilter,
      }));
    }
    setExportModalOpen(true);
  };

  const currentModeBadge = MODE_BADGES[dianConfig.operation_mode || 'simulation'] || MODE_BADGES.simulation;

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <ControlPanel
        onHome={onHome}
        breadcrumbs={
          selectedInvoice
            ? [
                {
                  label:
                    section === 'purchases'
                      ? 'Compras & Proveedores'
                      : section === 'receivables'
                      ? 'Cartera Clientes (CxC)'
                      : 'Facturación Electrónica DIAN',
                  onClick: () => setSelectedInvoice(null),
                },
                { label: selectedInvoice.dian_stamp?.dian_number || selectedInvoice.name },
              ]
            : [
                { label: 'Finanzas' },
                {
                  label:
                    section === 'purchases'
                      ? 'Compras & Proveedores (CxP)'
                      : section === 'receivables'
                      ? 'Cartera por Cliente (CxC)'
                      : 'Facturación Electrónica DIAN',
                },
              ]
        }
        searchTerm={!selectedInvoice && section !== 'receivables' ? searchTerm : undefined}
        onSearchChange={!selectedInvoice && section !== 'receivables' ? setSearchTerm : undefined}
        showViewSwitcher={false}
        extraButtons={
          <div className="flex flex-wrap items-center gap-2">
            {!selectedInvoice && section === 'purchases' && (
              <button
                onClick={() => setPurchaseModalOpen(true)}
                className="flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition shadow-xs cursor-pointer"
              >
                <PackagePlus className="w-4 h-4" />
                <span>Nueva Compra</span>
              </button>
            )}

            {!selectedInvoice && section === 'invoices' && (
              <>
                <button
                  onClick={() => setCreateModalOpen(true)}
                  className="flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold transition shadow-xs cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Nueva Factura</span>
                </button>
                <button
                  onClick={handleOpenExportForCurrentFilter}
                  className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 text-xs font-bold transition cursor-pointer"
                  title="Exportar libro de facturación DIAN en Excel (.xlsx) o CSV para tu contador"
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                  <span>Excel Contador</span>
                </button>
              </>
            )}

            <button
              onClick={() => setDianModalOpen(true)}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold transition shadow-2xs cursor-pointer ${currentModeBadge.cls}`}
              title="Configurar DIAN Software Propio, Resolución, Certificado .p12 y Correo SMTP"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>DIAN: {currentModeBadge.label}</span>
            </button>

            {selectedInvoice && (
              <button
                onClick={() => setSelectedInvoice(null)}
                className="flex items-center space-x-1 text-slate-600 hover:text-slate-900 border border-slate-300 bg-white px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Volver al listado</span>
              </button>
            )}
          </div>
        }
      />

      <div className="flex-1 overflow-auto p-4 sm:p-5">
        {selectedInvoice ? (
          /* ================================================================
             VISTA DETALLE DOCUMENTO ELECTRÓNICO ESTILO SIIGO
             ================================================================ */
          (() => {
            const docMeta = getDocMeta(selectedInvoice.move_type);
            const stamp = selectedInvoice.dian_stamp;
            const isInvoice = selectedInvoice.move_type === 'out_invoice';
            const isPurchase = selectedInvoice.move_type === 'in_invoice';
            const canEmitDian =
              !isPurchase && selectedInvoice.state === 'posted' && (!stamp || stamp.status === 'rejected');

            return (
              <div className="max-w-5xl mx-auto bg-white rounded-2xl border border-slate-200 shadow-md overflow-hidden">
                {/* Barra de Acciones estilo Siigo */}
                <div className="bg-slate-50 border-b border-slate-200 px-5 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {selectedInvoice.state === 'draft' && (
                      <button
                        onClick={handlePostInvoice}
                        className="bg-blue-700 hover:bg-blue-800 text-white px-4 py-1.5 rounded-lg text-xs font-bold shadow-xs transition cursor-pointer uppercase tracking-wider"
                      >
                        {isPurchase ? 'Publicar y Sumar Stock' : 'Publicar Documento'}
                      </button>
                    )}

                    {canEmitDian && (
                      <button
                        onClick={() => handleEmitDian(selectedInvoice.id)}
                        disabled={emittingDian}
                        className="bg-indigo-700 hover:bg-indigo-800 text-white px-4 py-1.5 rounded-lg text-xs font-bold shadow-xs transition cursor-pointer uppercase tracking-wider flex items-center space-x-1.5 disabled:opacity-50"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>
                          {emittingDian
                            ? 'Firmando y emitiendo...'
                            : stamp?.status === 'rejected'
                            ? 'Reintentar Envío DIAN'
                            : 'Emitir a la DIAN'}
                        </span>
                      </button>
                    )}

                    {(isInvoice || isPurchase) &&
                      selectedInvoice.state === 'posted' &&
                      selectedInvoice.payment_state !== 'paid' && (
                        <button
                          onClick={handleOpenPaymentModal}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-1.5 rounded-lg text-xs font-bold shadow-xs transition cursor-pointer flex items-center space-x-1.5"
                        >
                          <CreditCard className="w-3.5 h-3.5" />
                          <span>{isPurchase ? 'Registrar Pago a Proveedor' : 'Registrar Pago'}</span>
                        </button>
                      )}

                    {isInvoice && selectedInvoice.state === 'posted' && (
                      <button
                        onClick={() => setNoteModalOpen(true)}
                        className="bg-white hover:bg-amber-50 text-amber-800 border border-amber-300 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center space-x-1.5"
                      >
                        <FileMinus2 className="w-3.5 h-3.5" />
                        <span>Nota Crédito / Débito</span>
                      </button>
                    )}

                    {/* Selector de Impresión: 2 opciones claras (Factura PDF con QR vs Solo Tirilla de Pago) */}
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setPrintMenuOpen((v) => !v)}
                        className="bg-slate-800 hover:bg-slate-900 text-white px-3.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center space-x-1.5 cursor-pointer shadow-xs"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Imprimir</span>
                        <ChevronDown className="w-3.5 h-3.5 opacity-80" />
                      </button>

                      {printMenuOpen && (
                        <>
                          <div
                            className="fixed inset-0 z-30"
                            onClick={() => setPrintMenuOpen(false)}
                          />
                          <div className="absolute left-0 mt-1.5 w-64 bg-white rounded-2xl shadow-xl border border-slate-200 p-1.5 z-40 space-y-1">
                            <a
                              href={withAuthToken(`/invoicing/${selectedInvoice.id}/pdf`)}
                              target="_blank"
                              rel="noreferrer"
                              onClick={() => setPrintMenuOpen(false)}
                              className="flex items-start space-x-2.5 p-2.5 rounded-xl hover:bg-blue-50 transition"
                            >
                              <FileText className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                              <div>
                                <div className="text-xs font-black text-slate-900">Factura PDF Normal (con QR)</div>
                                <div className="text-[10px] text-slate-500">Formato carta completo con QR DIAN y CUFE</div>
                              </div>
                            </a>
                            <a
                              href={withAuthToken(`/invoicing/${selectedInvoice.id}/payment-ticket`)}
                              target="_blank"
                              rel="noreferrer"
                              onClick={() => setPrintMenuOpen(false)}
                              className="flex items-start space-x-2.5 p-2.5 rounded-xl hover:bg-emerald-50 transition"
                            >
                              <Printer className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                              <div>
                                <div className="text-xs font-black text-slate-900">Solo Tirilla de Pago (80mm)</div>
                                <div className="text-[10px] text-slate-500">Tirilla térmica compacta de mostrador (sin QR/CUFE)</div>
                              </div>
                            </a>
                          </div>
                        </>
                      )}
                    </div>

                    <a
                      href={withAuthToken(`/invoicing/${selectedInvoice.id}/zip`)}
                      target="_blank"
                      rel="noreferrer"
                      className="bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center space-x-1.5"
                      title="Descargar ZIP cliente con PDF + AttachedDocument XML"
                    >
                      <FileArchive className="w-3.5 h-3.5 text-blue-600" />
                      <span>ZIP Cliente</span>
                    </a>

                    <button
                      type="button"
                      onClick={handleOpenEmailModal}
                      className="bg-white hover:bg-blue-50 text-blue-800 border border-blue-200 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center space-x-1.5"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>Enviar Correo</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteInvoice(selectedInvoice.id)}
                      className="flex items-center space-x-1 px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-bold transition cursor-pointer"
                      title="Eliminar documento"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Status Stepper */}
                  <div className="flex items-center text-xs font-bold rounded-lg border border-slate-200 overflow-hidden bg-white">
                    <div
                      className={`px-3 py-1.5 ${
                        selectedInvoice.state === 'draft' ? 'bg-blue-700 text-white' : 'text-slate-400 bg-slate-50'
                      }`}
                    >
                      Borrador
                    </div>
                    <div
                      className={`px-3 py-1.5 border-l border-slate-200 ${
                        selectedInvoice.state === 'posted' && !stamp
                          ? 'bg-blue-700 text-white'
                          : 'text-slate-400 bg-slate-50'
                      }`}
                    >
                      Publicado
                    </div>
                    <div
                      className={`px-3 py-1.5 border-l border-slate-200 ${
                        stamp?.status === 'accepted'
                          ? 'bg-emerald-600 text-white'
                          : stamp?.status === 'rejected'
                          ? 'bg-rose-600 text-white'
                          : 'text-slate-400 bg-slate-50'
                      }`}
                    >
                      DIAN
                    </div>
                  </div>
                </div>

                {/* Hoja del Documento */}
                <div className="p-6 space-y-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <span className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase border mb-1.5 ${docMeta.badge}`}>
                        {docMeta.full}
                      </span>
                      <h1 className="text-3xl font-black text-slate-900 tracking-tight">
                        {stamp?.dian_number || selectedInvoice.name}
                      </h1>
                      {stamp?.dian_number && (
                        <div className="text-xs text-slate-400 font-mono">
                          Ref. interna: {selectedInvoice.name}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col items-end gap-1.5">
                      {isInvoice && selectedInvoice.payment_state === 'paid' && (
                        <div className="border-2 border-emerald-500 bg-emerald-50 text-emerald-700 px-4 py-1 rounded-xl font-black text-xs uppercase tracking-widest">
                          ✓ TOTALMENTE PAGADA
                        </div>
                      )}
                      {stamp?.email_sent && (
                        <span className="inline-flex items-center space-x-1 text-[11px] font-bold text-blue-700 bg-blue-50 px-2.5 py-1 rounded-lg border border-blue-200">
                          <Mail className="w-3.5 h-3.5" />
                          <span>Enviada a {stamp.email_sent_to}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Panel Validador Fiscal Pre-DIAN (antes de emitir) */}
                  {preflight && (!stamp || stamp.status !== 'accepted') && (
                    <div
                      className={`rounded-2xl p-4 border text-xs space-y-2 ${
                        !preflight.ready
                          ? 'bg-rose-50 border-rose-300 text-rose-950'
                          : preflight.warnings?.length > 0
                          ? 'bg-amber-50 border-amber-300 text-amber-950'
                          : 'bg-emerald-50 border-emerald-300 text-emerald-950'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center space-x-2 font-black">
                          {!preflight.ready ? (
                            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                          ) : preflight.warnings?.length > 0 ? (
                            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          )}
                          <span>
                            {!preflight.ready
                              ? 'Validación Pre-DIAN: Corrige estos requisitos antes de emitir'
                              : preflight.warnings?.length > 0
                              ? 'Validación Pre-DIAN: Lista para emitir (con observaciones fiscales)'
                              : 'Validación Pre-DIAN: Documento 100% listo para firmar y emitir'}
                          </span>
                        </div>
                        {!preflight.ready && (
                          <button
                            type="button"
                            onClick={() => setDianModalOpen(true)}
                            className="px-2.5 py-1 rounded-lg bg-white border border-rose-300 text-rose-800 font-bold text-[11px] hover:bg-rose-100 cursor-pointer shrink-0"
                          >
                            Abrir Config DIAN
                          </button>
                        )}
                      </div>

                      {preflight.errors?.length > 0 && (
                        <ul className="list-disc pl-5 space-y-0.5 text-rose-800 font-semibold">
                          {preflight.errors.map((e, i) => (
                            <li key={i}>{e}</li>
                          ))}
                        </ul>
                      )}
                      {preflight.warnings?.length > 0 && (
                        <ul className="list-disc pl-5 space-y-0.5 text-amber-800">
                          {preflight.warnings.map((w, i) => (
                            <li key={i}>{w}</li>
                          ))}
                        </ul>
                      )}
                      {preflight.infos?.length > 0 && (
                        <div className="flex flex-wrap gap-2 pt-0.5">
                          {preflight.infos.map((inf, i) => (
                            <span
                              key={i}
                              className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-lg bg-white/80 border border-slate-200 text-[11px] text-slate-700"
                            >
                              <Info className="w-3 h-3 text-blue-600 shrink-0" />
                              <span>{inf}</span>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Tarjeta Visual de Certificación DIAN + Código QR Escaneable */}
                  {stamp && (
                    <div
                      className={`rounded-2xl p-4 border flex flex-col md:flex-row items-start md:items-center justify-between gap-4 ${
                        stamp.status === 'accepted'
                          ? 'bg-emerald-50/70 border-emerald-300'
                          : 'bg-rose-50/70 border-rose-300'
                      }`}
                    >
                      <div className="flex items-start space-x-4 flex-1 min-w-0">
                        {/* Código QR Real generado por backend */}
                        <div className="bg-white p-1.5 rounded-xl border border-slate-200 shadow-2xs shrink-0">
                          <img
                            src={withAuthToken(`/invoicing/${selectedInvoice.id}/qr`)}
                            alt="Código QR Oficial DIAN"
                            className="w-24 h-24 object-contain"
                          />
                        </div>

                        <div className="space-y-1.5 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {stamp.status === 'accepted' ? (
                              <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />
                            ) : (
                              <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
                            )}
                            <span className="font-black text-slate-900 text-sm">
                              {stamp.status === 'accepted'
                                ? stamp.environment === 'produccion'
                                  ? 'Documento Aceptado Oficialmente por la DIAN'
                                  : stamp.environment === 'habilitacion'
                                  ? 'Validado en Ambiente de Habilitación DIAN'
                                  : 'Validado en Modo Simulación Local (UBL 2.1 + XAdES-EPES)'
                                : 'Documento Rechazado por la DIAN'}
                            </span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-white border border-slate-300 text-slate-700 font-mono">
                              {stamp.is_signed_real ? 'Firma .p12 Oficial' : 'Firma Prueba Local'}
                            </span>
                          </div>

                          <div className="text-xs text-slate-600 font-mono flex items-center space-x-2">
                            <span className="font-bold text-slate-800 shrink-0">{docMeta.codeLabel}:</span>
                            <span className="truncate bg-white/90 px-2 py-0.5 rounded border border-slate-200 text-[11px]">
                              {stamp.cufe}
                            </span>
                            <button
                              onClick={() => handleCopyCufe(stamp.cufe)}
                              className="text-slate-500 hover:text-blue-700 p-1 cursor-pointer shrink-0"
                              title={`Copiar ${docMeta.codeLabel} completo`}
                            >
                              {copiedCufe ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                            </button>
                          </div>

                          {stamp.dian_status_message && (
                            <p className="text-[11px] text-slate-600">{stamp.dian_status_message}</p>
                          )}

                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <a
                              href={withAuthToken(`/invoicing/${selectedInvoice.id}/dian-xml`)}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center space-x-1 px-2.5 py-1 bg-white border border-slate-300 rounded-lg text-slate-700 text-[11px] font-bold hover:bg-slate-50"
                            >
                              <FileCode className="w-3.5 h-3.5 text-blue-600" />
                              <span>XML UBL 2.1</span>
                            </a>
                            <a
                              href={withAuthToken(`/invoicing/${selectedInvoice.id}/attached-document`)}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center space-x-1 px-2.5 py-1 bg-white border border-slate-300 rounded-lg text-slate-700 text-[11px] font-bold hover:bg-slate-50"
                            >
                              <Download className="w-3.5 h-3.5 text-indigo-600" />
                              <span>AttachedDocument</span>
                            </a>
                            <a
                              href={`https://catalogo-vpfe${stamp.environment === 'produccion' ? '' : '-hab'}.dian.gov.co/document/searchqr?documentkey=${stamp.cufe}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center space-x-1 px-2.5 py-1 bg-white border border-emerald-300 rounded-lg text-emerald-800 text-[11px] font-bold hover:bg-emerald-50"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>Verificar en DIAN</span>
                            </a>
                            <button
                              type="button"
                              onClick={() => handleCheckDianStatus(selectedInvoice.id)}
                              disabled={checkingStatus}
                              className="inline-flex items-center space-x-1 px-2.5 py-1 bg-white border border-slate-300 rounded-lg text-slate-700 text-[11px] font-bold hover:bg-slate-50 cursor-pointer"
                            >
                              <RefreshCw className={`w-3.5 h-3.5 ${checkingStatus ? 'animate-spin' : ''}`} />
                              <span>Estado DIAN</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Referencia Nota Crédito/Débito */}
                  {selectedInvoice.origin_invoice_id && (
                    <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                      <b>Documento Referenciado:</b> {selectedInvoice.invoice_origin} ·{' '}
                      <b>Concepto DIAN ({selectedInvoice.discrepancy_code}):</b> {selectedInvoice.discrepancy_reason}
                    </div>
                  )}

                  {/* Cabecera Cliente y Fechas */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 p-4 rounded-xl border border-slate-200/80">
                    <div>
                      <span className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Adquiriente / Cliente</span>
                      <div className="font-bold text-slate-900 text-base">{selectedInvoice.partner?.name}</div>
                      <div className="text-xs text-slate-600 font-mono">NIT / C.C.: {selectedInvoice.partner?.vat || 'Sin registro'}</div>
                      <div className="text-xs text-slate-500">{selectedInvoice.partner?.email || 'Sin correo'}</div>
                      <div className="text-xs text-slate-500">{selectedInvoice.partner?.street} {selectedInvoice.partner?.city}</div>
                    </div>
                    <div className="space-y-1 text-xs text-slate-700">
                      <span className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Condiciones & Fechas</span>
                      <div><span className="font-semibold">Fecha Expedición:</span> {selectedInvoice.invoice_date}</div>
                      <div><span className="font-semibold">Fecha Vencimiento:</span> {selectedInvoice.invoice_date_due || selectedInvoice.invoice_date}</div>
                      <div>
                        <span className="font-semibold">Forma de Pago:</span>{' '}
                        {selectedInvoice.payment_form === '2' ? 'Crédito' : 'Contado'} (Cód. Medio: {selectedInvoice.payment_means_code || '10'})
                      </div>
                      <div>
                        <span className="font-semibold">Documento Origen:</span>{' '}
                        <span className="font-bold text-indigo-700">{selectedInvoice.invoice_origin || 'Factura Directa'}</span>
                      </div>
                    </div>
                  </div>

                  {/* Líneas */}
                  <div>
                    <h4 className="text-xs font-bold uppercase text-slate-500 mb-2">Detalle del Documento</h4>
                    <div className="border border-slate-200 rounded-xl overflow-x-auto">
                      <table className="w-full min-w-[540px] text-left text-xs">
                        <thead className="bg-slate-100 text-slate-600 uppercase font-semibold">
                          <tr>
                            <th className="py-2.5 px-3">Concepto / Producto</th>
                            <th className="py-2.5 px-2 text-center w-32">Presentación</th>
                            <th className="py-2.5 px-3 text-right">Cantidad</th>
                            <th className="py-2.5 px-3 text-right">Vlr. Unitario</th>
                            <th className="py-2.5 px-3 text-right">IVA</th>
                            <th className="py-2.5 px-3 text-right">Total Línea</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {selectedInvoice.invoice_lines?.map((il) => (
                            <tr key={il.id}>
                              <td className="py-2.5 px-3 font-semibold text-slate-800">{il.name}</td>
                              <td className="py-2.5 px-2 text-center">
                                {(() => {
                                  const badge = getPresentationBadge(il.uom_name || il.product?.uom_name);
                                  return (
                                    <span className={`inline-flex items-center space-x-1 px-2 py-0.5 rounded-md text-[10px] font-black border uppercase tracking-wider ${badge.color}`}>
                                      <span>{badge.icon}</span>
                                      <span>{il.uom_name || badge.label}</span>
                                    </span>
                                  );
                                })()}
                              </td>
                              <td className="py-2.5 px-3 text-right font-bold">{il.quantity}</td>
                              <td className="py-2.5 px-3 text-right">{formatCOP(il.price_unit)}</td>
                              <td className="py-2.5 px-3 text-right">
                                {il.tax_percent === 0 ? (
                                  <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                    0% Exento
                                  </span>
                                ) : (
                                  <span className="font-semibold text-slate-600">{il.tax_percent}%</span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right font-bold text-slate-900">
                                {formatCOP(il.price_total)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Totales */}
                    <div className="flex flex-col sm:flex-row justify-between items-start gap-4 mt-4">
                      <div className="text-xs text-slate-500 max-w-md">
                        {selectedInvoice.narration && (
                          <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                            <span className="font-bold text-slate-700 block mb-0.5">Observaciones:</span>
                            {selectedInvoice.narration}
                          </div>
                        )}
                      </div>

                      <div className="w-full sm:w-72 space-y-1.5 text-xs bg-slate-50 p-4 rounded-xl border border-slate-200">
                        <div className="flex justify-between text-slate-600">
                          <span>Subtotal (Base Gravable):</span>
                          <span className="font-semibold">{formatCOP(selectedInvoice.amount_untaxed)}</span>
                        </div>
                        <div className="flex justify-between text-slate-600">
                          <span>Total IVA:</span>
                          <span className="font-semibold">{formatCOP(selectedInvoice.amount_tax)}</span>
                        </div>
                        <div className="flex justify-between text-sm font-black text-slate-900 pt-2 border-t border-slate-200">
                          <span>Total Documento:</span>
                          <span className="text-blue-700">{formatCOP(selectedInvoice.amount_total)}</span>
                        </div>
                        {isInvoice && (
                          <div className="flex justify-between text-sm font-bold text-rose-600 pt-1">
                            <span>Saldo Pendiente:</span>
                            <span>{formatCOP(selectedInvoice.amount_residual)}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Historial de Pagos */}
                  {selectedInvoice.payments?.length > 0 && (
                    <div className="pt-4 border-t border-slate-200">
                      <h4 className="text-xs font-bold uppercase text-slate-500 mb-2">Historial de Pagos y Recibos de Caja</h4>
                      <div className="bg-slate-50 rounded-xl border border-slate-200 overflow-x-auto">
                        <table className="w-full min-w-[480px] text-left text-xs">
                          <thead className="bg-slate-100 text-slate-600 uppercase font-semibold">
                            <tr>
                              <th className="py-2 px-3">Recibo</th>
                              <th className="py-2 px-3">Fecha</th>
                              <th className="py-2 px-3">Método</th>
                              <th className="py-2 px-3">Nota</th>
                              <th className="py-2 px-3 text-right">Importe Pagado</th>
                              <th className="py-2 px-3 text-center">Comprobante</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {selectedInvoice.payments.map((p) => (
                              <tr key={p.id}>
                                <td className="py-2 px-3 font-mono font-bold text-slate-700">{p.name}</td>
                                <td className="py-2 px-3 text-slate-600">{p.payment_date}</td>
                                <td className="py-2 px-3 capitalize text-slate-600">{p.payment_method}</td>
                                <td className="py-2 px-3 text-slate-500">{p.memo || '-'}</td>
                                <td className="py-2 px-3 text-right font-bold text-emerald-700">
                                  {formatCOP(p.amount)}
                                </td>
                                <td className="py-2 px-3 text-center">
                                  <a
                                    href={withAuthToken(`/invoicing/${selectedInvoice.id}/payments/${p.id}/pdf`)}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-white border border-emerald-300 text-emerald-800 hover:bg-emerald-50 text-[11px] font-bold"
                                  >
                                    <FileText className="w-3 h-3" />
                                    <span>Recibo PDF</span>
                                  </a>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })()
        ) : section === 'receivables' ? (
          /* ================================================================
             VISTA CARTERA POR CLIENTE (CUENTAS POR COBRAR + MORA + PDF)
             ================================================================ */
          <ReceivablesPanel onSelectInvoice={(id) => handleSelectInvoice(id)} />
        ) : section === 'purchases' ? (
          /* ================================================================
             VISTA COMPRAS A PROVEEDORES (CXP + ENTRADA AUTOMÁTICA DE STOCK)
             ================================================================ */
          (() => {
            const purchasesByDate = purchases.filter((p) => matchesDateFilter(p.invoice_date, dateFilter));
            const filteredPurchases = purchasesByDate.filter((p) => {
              if (!searchTerm.trim()) return true;
              const q = searchTerm.toLowerCase();
              return (
                p.name?.toLowerCase().includes(q) ||
                p.invoice_origin?.toLowerCase().includes(q) ||
                p.partner?.name?.toLowerCase().includes(q)
              );
            });
            const totalPurchased = purchasesByDate.reduce((acc, p) => acc + (p.amount_total || 0), 0);
            const totalToPay = purchasesByDate
              .filter((p) => p.state === 'posted' && p.payment_state !== 'paid')
              .reduce((acc, p) => acc + (p.amount_residual || 0), 0);
            return (
              <div className="space-y-4">
                <DateFilterBar
                  value={dateFilter}
                  onChange={setDateFilter}
                  totalCount={filteredPurchases.length}
                />

                <div className="erp-card overflow-hidden grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
                  <div className="p-4">
                    <span className="text-xs font-medium text-slate-500">
                      Total compras ({getDateFilterLabel(dateFilter)})
                    </span>
                    <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums" style={{ fontFamily: 'var(--font-display)' }}>
                      {formatCOP(totalPurchased)}
                    </div>
                  </div>
                  <div className="p-4">
                    <span className="text-xs font-medium text-amber-700">Cuentas por pagar (CxP)</span>
                    <div className="text-2xl font-bold text-amber-700 mt-1 tabular-nums" style={{ fontFamily: 'var(--font-display)' }}>
                      {formatCOP(totalToPay)}
                    </div>
                  </div>
                  <div className="p-4">
                    <span className="text-xs font-medium text-emerald-700">Facturas proveedor</span>
                    <div className="text-2xl font-bold text-emerald-700 mt-1 tabular-nums" style={{ fontFamily: 'var(--font-display)' }}>
                      {purchasesByDate.length}
                    </div>
                  </div>
                </div>

                <div className="erp-card overflow-x-auto">
                  <table className="w-full min-w-[760px] text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-[11px] font-semibold">
                      <tr>
                        <th className="py-3 px-4">N° compra</th>
                        <th className="py-3 px-4">Fact. proveedor</th>
                        <th className="py-3 px-4">Proveedor</th>
                        <th className="py-3 px-4">Fecha / venc.</th>
                        <th className="py-3 px-4 text-right">Total</th>
                        <th className="py-3 px-4 text-right">Por pagar</th>
                        <th className="py-3 px-4 text-center">Estado pago</th>
                        <th className="py-3 px-4 text-center">Inventario</th>
                        <th className="py-3 px-4 text-center">Acciones</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredPurchases.length === 0 ? (
                        <tr>
                          <td colSpan="9" className="py-10 text-center text-slate-400">
                            {dateFilter.mode !== 'all' ? (
                              <>No hay compras registradas en <b>{getDateFilterLabel(dateFilter)}</b>.</>
                            ) : (
                              <>Aún no has registrado compras a proveedores. Pulsa <b>"Nueva Compra"</b> para ingresar mercancía al inventario y controlar Cuentas por Pagar.</>
                            )}
                          </td>
                        </tr>
                      ) : (
                        filteredPurchases.map((p) => (
                          <tr
                            key={p.id}
                            onClick={() => handleSelectInvoice(p.id)}
                            className="hover:bg-slate-50 cursor-pointer transition-colors"
                          >
                            <td className="py-3 px-4 font-mono font-bold text-emerald-700">{p.name}</td>
                            <td className="py-3 px-4 font-mono text-xs text-slate-600">{p.invoice_origin || '-'}</td>
                            <td className="py-3 px-4">
                              <div className="font-semibold text-slate-900">{p.partner?.name}</div>
                              <div className="text-[11px] text-slate-400 font-mono">{p.partner?.vat || ''}</div>
                            </td>
                            <td className="py-3 px-4 text-xs text-slate-500">
                              <div>{p.invoice_date}</div>
                              <div className="text-[10px] text-slate-400">Vence: {p.invoice_date_due || p.invoice_date}</div>
                            </td>
                            <td className="py-3 px-4 text-right font-black text-slate-900">{formatCOP(p.amount_total)}</td>
                            <td className="py-3 px-4 text-right font-bold text-amber-700">{formatCOP(p.amount_residual)}</td>
                            <td className="py-3 px-4 text-center">
                              <span
                                className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                                  p.payment_state === 'paid'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : p.payment_state === 'partial'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-rose-100 text-rose-700'
                                }`}
                              >
                                {p.payment_state === 'paid' ? 'Pagada' : p.payment_state === 'partial' ? 'Abonada' : 'Por Pagar'}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-center">
                              <span
                                className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                                  p.state === 'posted'
                                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                    : 'bg-slate-100 text-slate-500'
                                }`}
                              >
                                {p.state === 'posted' ? 'Stock Sumado' : 'Borrador'}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-center" onClick={(e) => e.stopPropagation()}>
                              <button
                                type="button"
                                onClick={() => handleDeleteInvoice(p.id)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                                title="Eliminar compra (revierte stock)"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()
        ) : (
          /* ================================================================
             VISTA LISTADO ESTILO SIIGO (KPIS + TABS + TABLA DOCUMENTOS)
             ================================================================ */
          <div className="space-y-4">
            {/* Filtro por Mes / Rango de Fechas */}
            <DateFilterBar
              value={dateFilter}
              onChange={setDateFilter}
              totalCount={filteredInvoices.length}
              extraAction={
                dateFilter.mode !== 'all' ? (
                  <button
                    type="button"
                    onClick={handleOpenExportForCurrentFilter}
                    className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 font-semibold transition cursor-pointer"
                    title="Exportar a Excel el periodo filtrado"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                    <span>Exportar periodo</span>
                  </button>
                ) : null
              }
            />

            {/* 1. Fila de 4 Tarjetas KPI con jerarquía clara y sparklines SVG */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {/* Total facturado del período */}
              <div className="erp-card p-4 flex flex-col justify-between gap-2 hover:border-blue-300 transition">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    Total facturado {dateFilter.mode !== 'all' ? '· Período' : ''}
                  </span>
                  <MiniSparkline data={kpis.sparkBilled} color="#2563eb" id="billed" />
                </div>
                <div>
                  <div className="text-2xl font-black text-slate-900 tabular-nums tracking-tight">
                    {loading ? <span className="inline-block w-28 h-7 rounded erp-skeleton" /> : formatCOP(kpis.totalBilled)}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                    {kpis.salesCount} {kpis.salesCount === 1 ? 'factura' : 'facturas'} · IVA {formatCOP(kpis.totalTax)}
                  </div>
                </div>
              </div>

              {/* Por cobrar */}
              <div
                role="button"
                tabIndex={0}
                onClick={() => setStatusChipFilter(statusChipFilter === 'receivable' ? 'all' : 'receivable')}
                onKeyDown={(e) => e.key === 'Enter' && setStatusChipFilter(statusChipFilter === 'receivable' ? 'all' : 'receivable')}
                className={`erp-card p-4 flex flex-col justify-between gap-2 cursor-pointer transition text-left ${
                  statusChipFilter === 'receivable' ? 'border-amber-400 ring-2 ring-amber-400/20' : 'hover:border-amber-300'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Por cobrar</span>
                  <MiniSparkline data={kpis.sparkPending} color="#d97706" id="pending" />
                </div>
                <div>
                  <div className="text-2xl font-black text-slate-900 tabular-nums tracking-tight">
                    {loading ? <span className="inline-block w-28 h-7 rounded erp-skeleton" /> : formatCOP(kpis.totalPending)}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                    {kpis.receivableCount} {kpis.receivableCount === 1 ? 'documento pendiente' : 'documentos pendientes'}
                  </div>
                </div>
              </div>

              {/* Vencido (en rojo) */}
              <div
                role="button"
                tabIndex={0}
                onClick={() => setStatusChipFilter(statusChipFilter === 'overdue' ? 'all' : 'overdue')}
                onKeyDown={(e) => e.key === 'Enter' && setStatusChipFilter(statusChipFilter === 'overdue' ? 'all' : 'overdue')}
                className={`erp-card p-4 flex flex-col justify-between gap-2 cursor-pointer transition text-left ${
                  kpis.overdueCount > 0 ? 'border-rose-200 bg-rose-50/25' : ''
                } ${statusChipFilter === 'overdue' ? 'border-rose-500 ring-2 ring-rose-500/20' : 'hover:border-rose-300'}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className={`text-[11px] font-bold uppercase tracking-wide ${kpis.overdueCount > 0 ? 'text-rose-700' : 'text-slate-500'}`}>
                    Vencido
                  </span>
                  <MiniSparkline data={kpis.sparkOverdue} color="#e11d48" id="overdue" />
                </div>
                <div>
                  <div className={`text-2xl font-black tabular-nums tracking-tight ${kpis.overdueCount > 0 ? 'text-rose-700' : 'text-slate-900'}`}>
                    {loading ? <span className="inline-block w-28 h-7 rounded erp-skeleton" /> : formatCOP(kpis.totalOverdue)}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                    {kpis.overdueCount === 0
                      ? 'Sin cartera vencida'
                      : `${kpis.overdueCount} ${kpis.overdueCount === 1 ? 'factura en mora' : 'facturas en mora'}`}
                  </div>
                </div>
              </div>

              {/* Pendiente de DIAN */}
              <div
                role="button"
                tabIndex={0}
                onClick={() => setStatusChipFilter(statusChipFilter === 'rejected' ? 'all' : 'rejected')}
                onKeyDown={(e) => e.key === 'Enter' && setStatusChipFilter(statusChipFilter === 'rejected' ? 'all' : 'rejected')}
                className={`erp-card p-4 flex flex-col justify-between gap-2 cursor-pointer transition text-left ${
                  kpis.pendingDianCount > 0 ? 'border-orange-200 bg-orange-50/20' : ''
                } hover:border-orange-300`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Pendiente de DIAN</span>
                  <MiniSparkline data={kpis.sparkDian} color="#ea580c" id="dian" />
                </div>
                <div>
                  <div className={`text-2xl font-black tabular-nums tracking-tight ${kpis.pendingDianCount > 0 ? 'text-orange-700' : 'text-emerald-700'}`}>
                    {loading ? <span className="inline-block w-14 h-7 rounded erp-skeleton" /> : kpis.pendingDianCount}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                    {kpis.rejectedDianCount > 0
                      ? `${kpis.rejectedDianCount} rechazada${kpis.rejectedDianCount === 1 ? '' : 's'} por corregir`
                      : kpis.pendingDianCount === 0
                      ? 'Todo al día ante DIAN'
                      : 'Sin validar / borrador'}
                  </div>
                </div>
              </div>
            </div>

            {/* 2. Filtros en Chips con Conteo + Tipo de Documento */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrar por estado">
                {[
                  { id: 'all', label: 'Todos', count: chipCounts.all, activeCls: 'bg-slate-900 text-white border-slate-900' },
                  { id: 'emitted', label: 'Emitidas', count: chipCounts.emitted, activeCls: 'bg-emerald-700 text-white border-emerald-700' },
                  { id: 'receivable', label: 'Por cobrar', count: chipCounts.receivable, activeCls: 'bg-amber-600 text-white border-amber-600' },
                  { id: 'overdue', label: 'Vencidas', count: chipCounts.overdue, activeCls: 'bg-rose-600 text-white border-rose-600' },
                  { id: 'rejected', label: 'Rechazadas', count: chipCounts.rejected, activeCls: 'bg-rose-800 text-white border-rose-800' },
                ].map((chip) => {
                  const active = statusChipFilter === chip.id;
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => setStatusChipFilter(chip.id)}
                      aria-pressed={active}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition cursor-pointer ${
                        active
                          ? chip.activeCls
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50 hover:border-slate-300'
                      }`}
                    >
                      <span>{chip.label}</span>
                      <span
                        className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold tabular-nums ${
                          active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {chip.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2.5 ml-auto">
                <div className="inline-flex bg-white border border-slate-200 rounded-lg p-0.5 gap-0.5">
                  {[
                    { id: 'all', label: 'Todos' },
                    { id: 'out_invoice', label: 'Facturas' },
                    { id: 'out_refund', label: 'NC' },
                    { id: 'out_debit', label: 'ND' },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setTypeFilter(tab.id)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                        typeFilter === tab.id
                          ? 'bg-blue-700 text-white'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="text-[11px] text-slate-500 hidden sm:block">
                  Prefijo: <b className="font-mono text-slate-800">{dianConfig.resolution_prefix || 'SETP'}</b> · Sig.:{' '}
                  <b className="font-mono text-blue-700">{dianConfig.resolution_current}</b>
                </div>
              </div>
            </div>

            {/* 3. Tabla de Documentos (Escritorio) + Tarjetas Apiladas (Móvil) */}
            {loading ? (
              <div className="erp-card p-4 space-y-3" aria-busy="true" aria-label="Cargando documentos electrónicos">
                {[1, 2, 3, 4, 5].map((n) => (
                  <div key={n} className="grid grid-cols-12 gap-3 items-center py-2 border-b border-slate-100 last:border-0">
                    <div className="col-span-3 h-4 rounded erp-skeleton" />
                    <div className="col-span-2 h-5 rounded-full erp-skeleton" />
                    <div className="col-span-3 h-4 rounded erp-skeleton" />
                    <div className="col-span-2 h-4 rounded erp-skeleton" />
                    <div className="col-span-2 h-6 rounded erp-skeleton" />
                  </div>
                ))}
              </div>
            ) : filteredInvoices.length === 0 ? (
              <div className="erp-card py-12 px-6 text-center space-y-3">
                <EmptyInvoicesIllustration />
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-slate-900">
                    {dateFilter.mode !== 'all'
                      ? `No hay documentos en ${getDateFilterLabel(dateFilter)}`
                      : statusChipFilter !== 'all' || searchTerm.trim()
                      ? 'Sin resultados para este filtro'
                      : 'Aún no tienes facturas electrónicas'}
                  </h3>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    {statusChipFilter !== 'all' || searchTerm.trim() || dateFilter.mode !== 'all'
                      ? 'Prueba cambiando el filtro de estado, el período o el texto de búsqueda.'
                      : 'Crea tu primera factura electrónica con CUFE, QR DIAN y envío automático al cliente.'}
                  </p>
                </div>
                <div className="pt-1 flex items-center justify-center gap-2">
                  {(statusChipFilter !== 'all' || typeFilter !== 'all' || dateFilter.mode !== 'all') && (
                    <button
                      type="button"
                      onClick={() => {
                        setStatusChipFilter('all');
                        setTypeFilter('all');
                        setDateFilter(DEFAULT_DATE_FILTER);
                      }}
                      className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition cursor-pointer"
                    >
                      Limpiar filtros
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setCreateModalOpen(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold shadow-xs transition cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Nueva factura</span>
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* Vista Tabla Escritorio */}
                <div className="hidden md:block erp-card overflow-x-auto">
                  <table className="w-full min-w-[920px] text-left text-xs">
                    <thead className="bg-white border-b border-slate-200">
                      <tr className="text-slate-600 text-[11px] font-semibold">
                        <th className="pt-3 pb-1.5 px-4">Documento / CUFE</th>
                        <th className="pt-3 pb-1.5 px-3">Tipo</th>
                        <th className="pt-3 pb-1.5 px-3">Cliente</th>
                        <th className="pt-3 pb-1.5 px-3">Fecha</th>
                        <th className="pt-3 pb-1.5 px-3 text-center">Estado DIAN</th>
                        <th className="pt-3 pb-1.5 px-3 text-right">Total</th>
                        <th className="pt-3 pb-1.5 px-3 min-w-[155px]">Estado de cobro</th>
                        <th className="pt-3 pb-1.5 px-3 text-center">Acciones</th>
                      </tr>
                      <tr className="text-left">
                        <th className="pb-2.5 px-4 font-normal">
                          <input
                            type="text"
                            value={colDocFilter}
                            onChange={(e) => setColDocFilter(e.target.value)}
                            placeholder="N° o CUFE..."
                            className="erp-col-filter"
                          />
                        </th>
                        <th className="pb-2.5 px-3 font-normal">
                          <select
                            value={typeFilter}
                            onChange={(e) => setTypeFilter(e.target.value)}
                            className="erp-col-filter cursor-pointer"
                          >
                            <option value="all">Todos</option>
                            <option value="out_invoice">Factura</option>
                            <option value="out_refund">Nota crédito</option>
                            <option value="out_debit">Nota débito</option>
                          </select>
                        </th>
                        <th className="pb-2.5 px-3 font-normal">
                          <input
                            type="text"
                            value={colClientFilter}
                            onChange={(e) => setColClientFilter(e.target.value)}
                            placeholder="Cliente o NIT..."
                            className="erp-col-filter"
                          />
                        </th>
                        <th className="pb-2.5 px-3 font-normal" />
                        <th className="pb-2.5 px-3 font-normal">
                          <select
                            value={colDianFilter}
                            onChange={(e) => setColDianFilter(e.target.value)}
                            className="erp-col-filter cursor-pointer"
                          >
                            <option value="all">Todos</option>
                            <option value="accepted">Aceptada</option>
                            <option value="pending">Pendiente</option>
                            <option value="rejected">Rechazada</option>
                          </select>
                        </th>
                        <th className="pb-2.5 px-3 font-normal" />
                        <th className="pb-2.5 px-3 font-normal" />
                        <th className="pb-2.5 px-3 font-normal text-center">
                          {(colDocFilter || colClientFilter || colDianFilter !== 'all') && (
                            <button
                              type="button"
                              onClick={() => {
                                setColDocFilter('');
                                setColClientFilter('');
                                setColDianFilter('all');
                              }}
                              className="text-[11px] font-medium text-[#0f5f73] hover:underline cursor-pointer"
                            >
                              Limpiar
                            </button>
                          )}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredInvoices.map((inv) => {
                        const meta = getDocMeta(inv.move_type);
                        const dianBadge = getDianStatusBadge(inv);
                        const progress = getPaymentProgress(inv);
                        const daysOverdue = getDaysOverdue(inv);
                        const cufe = inv.dian_stamp?.cufe;
                        const hasXml = Boolean(inv.dian_stamp?.cufe || inv.dian_stamp?.status === 'accepted');
                        const canCreditNote = inv.move_type === 'out_invoice' && inv.state === 'posted';

                        return (
                          <tr
                            key={inv.id}
                            onClick={() => handleSelectInvoice(inv.id)}
                            className="hover:bg-slate-50/90 cursor-pointer transition-colors"
                          >
                            {/* Documento + CUFE abreviado con copiar */}
                            <td className="py-3 px-4">
                              <div className="font-mono erp-link text-[13px]">
                                {inv.dian_stamp?.dian_number || inv.name}
                              </div>
                              <div className="flex items-center gap-1.5 mt-0.5">
                                {cufe ? (
                                  <>
                                    <span
                                      className="font-mono text-[10px] text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded"
                                      title={`${meta.codeLabel}: ${cufe}`}
                                    >
                                      {cufe.slice(0, 8)}…
                                    </span>
                                    <button
                                      type="button"
                                      onClick={(e) => handleCopyRowCufe(e, inv)}
                                      className="p-0.5 rounded text-slate-400 hover:text-blue-700 hover:bg-blue-50 transition cursor-pointer"
                                      title={`Copiar ${meta.codeLabel} completo`}
                                      aria-label={`Copiar ${meta.codeLabel} de ${inv.dian_stamp?.dian_number || inv.name}`}
                                    >
                                      {copiedRowId === inv.id ? (
                                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                                      ) : (
                                        <Copy className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                  </>
                                ) : (
                                  <span className="text-[10px] font-mono text-slate-400">{inv.name}</span>
                                )}
                              </div>
                            </td>

                            {/* Tipo */}
                            <td className="py-3 px-3">
                              <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border whitespace-nowrap ${meta.badge}`}>
                                {meta.short}
                              </span>
                            </td>

                            {/* Cliente */}
                            <td className="py-3 px-3 max-w-[200px]">
                              <div className="font-semibold text-slate-900 truncate">{inv.partner?.name}</div>
                              <div className="text-[10px] text-slate-500 font-mono truncate">{inv.partner?.vat || '—'}</div>
                            </td>

                            {/* Fecha */}
                            <td className="py-3 px-3 text-slate-600 tabular-nums whitespace-nowrap">
                              <div>{inv.invoice_date}</div>
                              {inv.invoice_date_due && inv.invoice_date_due !== inv.invoice_date && (
                                <div className="text-[10px] text-slate-400">Vence {inv.invoice_date_due}</div>
                              )}
                            </td>

                            {/* Estado DIAN */}
                            <td className="py-3 px-3 text-center whitespace-nowrap">
                              <span
                                title={dianBadge.tooltip}
                                className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${dianBadge.cls}`}
                              >
                                {dianBadge.label}
                              </span>
                            </td>

                            {/* Total */}
                            <td className="py-3 px-3 text-right whitespace-nowrap">
                              <div className="font-bold text-slate-900 tabular-nums text-[13px]">
                                {formatCOP(inv.amount_total)}
                              </div>
                              {inv.move_type !== 'out_refund' && Number(inv.amount_residual || 0) > 0.01 && (
                                <div className="text-[10px] font-semibold text-rose-600 tabular-nums">
                                  Saldo {formatCOP(inv.amount_residual)}
                                </div>
                              )}
                            </td>

                            {/* Estado de cobro con barra de progreso + mora */}
                            <td className="py-3 px-3">
                              <div className="flex items-center justify-between gap-2 text-[10px] font-bold mb-1">
                                <span className={progress.textCls}>{progress.label}</span>
                                {daysOverdue > 0 && (
                                  <span className="px-1.5 py-0.2 rounded bg-rose-100 text-rose-700 font-extrabold tabular-nums">
                                    {daysOverdue}d mora
                                  </span>
                                )}
                              </div>
                              <div
                                className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden"
                                role="progressbar"
                                aria-valuenow={progress.percent}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-label={`Progreso de pago: ${progress.percent}%`}
                              >
                                <div
                                  className={`h-full rounded-full transition-all ${progress.barCls}`}
                                  style={{ width: `${progress.percent}%` }}
                                />
                              </div>
                            </td>

                            {/* Acciones rápidas por fila */}
                            <td className="py-3 px-3 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                              <div className="inline-flex items-center gap-0.5">
                                <a
                                  href={withAuthToken(`/invoicing/${inv.id}/pdf`)}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="p-1.5 text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded-lg transition"
                                  title="Ver Factura PDF (con QR DIAN)"
                                  aria-label="Ver PDF"
                                >
                                  <FileText className="w-4 h-4" />
                                </a>

                                {hasXml ? (
                                  <a
                                    href={withAuthToken(`/invoicing/${inv.id}/dian-xml`)}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="p-1.5 text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition"
                                    title="Descargar XML UBL 2.1"
                                    aria-label="Descargar XML"
                                  >
                                    <FileCode className="w-4 h-4" />
                                  </a>
                                ) : (
                                  <span
                                    className="p-1.5 text-slate-300 cursor-not-allowed"
                                    title="XML disponible al emitir a la DIAN"
                                  >
                                    <FileCode className="w-4 h-4" />
                                  </span>
                                )}

                                <button
                                  type="button"
                                  onClick={() => handleOpenEmailModal(inv)}
                                  className="p-1.5 text-slate-500 hover:text-indigo-700 hover:bg-indigo-50 rounded-lg transition cursor-pointer"
                                  title="Reenviar por correo electrónico"
                                  aria-label="Reenviar por correo"
                                >
                                  <Mail className="w-4 h-4" />
                                </button>

                                {canCreditNote && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenNoteModal(inv)}
                                    className="p-1.5 text-slate-500 hover:text-purple-700 hover:bg-purple-50 rounded-lg transition cursor-pointer"
                                    title="Crear Nota Crédito / Débito"
                                    aria-label="Crear nota crédito"
                                  >
                                    <FileMinus2 className="w-4 h-4" />
                                  </button>
                                )}

                                <a
                                  href={withAuthToken(`/invoicing/${inv.id}/payment-ticket`)}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition"
                                  title="Imprimir tirilla de pago (80mm)"
                                  aria-label="Imprimir tirilla 80mm"
                                >
                                  <Printer className="w-4 h-4" />
                                </a>

                                <button
                                  type="button"
                                  onClick={() => handleDeleteInvoice(inv.id)}
                                  className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                                  title="Eliminar documento"
                                  aria-label="Eliminar documento"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Vista Tarjetas Apiladas (Móvil) */}
                <div className="md:hidden space-y-3">
                  {filteredInvoices.map((inv) => {
                    const meta = getDocMeta(inv.move_type);
                    const dianBadge = getDianStatusBadge(inv);
                    const progress = getPaymentProgress(inv);
                    const daysOverdue = getDaysOverdue(inv);
                    const cufe = inv.dian_stamp?.cufe;
                    const hasXml = Boolean(inv.dian_stamp?.cufe || inv.dian_stamp?.status === 'accepted');
                    const canCreditNote = inv.move_type === 'out_invoice' && inv.state === 'posted';

                    return (
                      <div
                        key={inv.id}
                        onClick={() => handleSelectInvoice(inv.id)}
                        className="erp-card p-3.5 space-y-2.5 cursor-pointer active:bg-slate-50 transition"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-mono font-bold text-blue-700 text-sm">
                              {inv.dian_stamp?.dian_number || inv.name}
                            </div>
                            <div className="text-xs font-semibold text-slate-900 mt-0.5">{inv.partner?.name}</div>
                            <div className="text-[11px] text-slate-500 tabular-nums">{inv.invoice_date}</div>
                          </div>
                          <div className="text-right shrink-0 space-y-1">
                            <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${meta.badge}`}>
                              {meta.short}
                            </span>
                            <div>
                              <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${dianBadge.cls}`}>
                                {dianBadge.label}
                              </span>
                            </div>
                          </div>
                        </div>

                        {cufe && (
                          <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                            <span className="font-mono text-[10px] text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                              {meta.codeLabel}: {cufe.slice(0, 8)}…
                            </span>
                            <button
                              type="button"
                              onClick={(e) => handleCopyRowCufe(e, inv)}
                              className="inline-flex items-center gap-1 text-[10px] font-semibold text-blue-700 cursor-pointer"
                            >
                              {copiedRowId === inv.id ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                              <span>{copiedRowId === inv.id ? 'Copiado' : 'Copiar'}</span>
                            </button>
                          </div>
                        )}

                        <div className="flex items-end justify-between gap-3 pt-1 border-t border-slate-100">
                          <div className="flex-1">
                            <div className="flex items-center gap-2 text-[10px] font-bold mb-1">
                              <span className={progress.textCls}>{progress.label}</span>
                              {daysOverdue > 0 && (
                                <span className="px-1.5 py-0.2 rounded bg-rose-100 text-rose-700">{daysOverdue}d mora</span>
                              )}
                            </div>
                            <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                              <div className={`h-full rounded-full ${progress.barCls}`} style={{ width: `${progress.percent}%` }} />
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="font-black text-slate-900 text-sm tabular-nums">{formatCOP(inv.amount_total)}</div>
                            {inv.move_type !== 'out_refund' && Number(inv.amount_residual || 0) > 0.01 && (
                              <div className="text-[10px] font-semibold text-rose-600 tabular-nums">
                                Saldo {formatCOP(inv.amount_residual)}
                              </div>
                            )}
                          </div>
                        </div>

                        <div
                          className="flex items-center justify-end gap-1 pt-2 border-t border-slate-100"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <a
                            href={withAuthToken(`/invoicing/${inv.id}/pdf`)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-semibold"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>PDF</span>
                          </a>
                          {hasXml && (
                            <a
                              href={withAuthToken(`/invoicing/${inv.id}/dian-xml`)}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 text-emerald-800 text-[11px] font-semibold"
                            >
                              <FileCode className="w-3.5 h-3.5" />
                              <span>XML</span>
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => handleOpenEmailModal(inv)}
                            className="p-1.5 rounded-lg bg-slate-100 text-slate-700 cursor-pointer"
                            aria-label="Reenviar por correo"
                          >
                            <Mail className="w-3.5 h-3.5" />
                          </button>
                          {canCreditNote && (
                            <button
                              type="button"
                              onClick={() => handleOpenNoteModal(inv)}
                              className="p-1.5 rounded-lg bg-purple-50 text-purple-700 cursor-pointer"
                              aria-label="Crear nota crédito"
                            >
                              <FileMinus2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteInvoice(inv.id)}
                            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                            aria-label="Eliminar documento"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Modal Registrar Pago */}
      {paymentModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-3xl shadow-xl max-w-sm w-full p-5 sm:p-6 border border-slate-100">
            <div className="flex items-center justify-between pb-3 border-b mb-4">
              <h3 className="text-lg font-bold text-slate-800">Registrar Pago</h3>
              <button onClick={() => setPaymentModalOpen(false)} className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleRegisterPayment} className="space-y-4 text-sm">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Importe a Cobrar (COP $) *</label>
                <input
                  type="number"
                  step="1"
                  max={selectedInvoice?.amount_residual}
                  required
                  value={paymentForm.amount}
                  onChange={(e) => setPaymentForm({ ...paymentForm, amount: parseFloat(e.target.value) || 0 })}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-xl font-bold text-lg text-slate-900"
                />
                <span className="text-[11px] text-slate-400 mt-0.5 block">
                  Máximo pendiente: {formatCOP(selectedInvoice?.amount_residual)}
                </span>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Método de Pago</label>
                <select
                  value={paymentForm.payment_method}
                  onChange={(e) => setPaymentForm({ ...paymentForm, payment_method: e.target.value })}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-xl bg-white"
                >
                  <option value="transfer">Transferencia Bancaria</option>
                  <option value="cash">Efectivo / Caja</option>
                  <option value="card">Tarjeta de Crédito / Débito</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Nota / Referencia</label>
                <input
                  type="text"
                  value={paymentForm.memo}
                  onChange={(e) => setPaymentForm({ ...paymentForm, memo: e.target.value })}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-xl"
                />
              </div>
              <div className="flex justify-end space-x-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setPaymentModalOpen(false)}
                  className="px-4 py-1.5 rounded-xl border border-slate-300 text-slate-600 font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                >
                  Confirmar Pago
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Enviar por Correo SMTP */}
      {emailModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-3xl shadow-xl max-w-md w-full p-6 border border-slate-100">
            <div className="flex items-center justify-between pb-3 border-b mb-4">
              <div className="flex items-center space-x-2">
                <Mail className="w-5 h-5 text-blue-700" />
                <h3 className="text-base font-black text-slate-900">Enviar Documento Electrónico</h3>
              </div>
              <button onClick={() => { setEmailModalOpen(false); setEmailTargetInvoice(null); }} className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSendEmail} className="space-y-4 text-xs">
              <p className="text-slate-600">
                Se adjuntará automáticamente el archivo <b>.ZIP</b> con la <b>Representación Gráfica PDF</b> (con QR) y el <b>AttachedDocument XML UBL 2.1</b>.
              </p>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Correo del Destinatario *</label>
                <input
                  type="email"
                  required
                  value={emailForm.recipient_email}
                  onChange={(e) => setEmailForm({ ...emailForm, recipient_email: e.target.value })}
                  placeholder="cliente@empresa.com"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Mensaje Adicional (Opcional)</label>
                <textarea
                  rows={3}
                  value={emailForm.custom_message}
                  onChange={(e) => setEmailForm({ ...emailForm, custom_message: e.target.value })}
                  placeholder="Gracias por su compra. Quedamos atentos a cualquier inquietud."
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                />
              </div>
              <div className="flex justify-end space-x-2 pt-2 border-t">
                <button
                  type="button"
                  onClick={() => { setEmailModalOpen(false); setEmailTargetInvoice(null); }}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-600 font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={sendingEmail}
                  className="flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{sendingEmail ? 'Enviando...' : 'Enviar ZIP por Correo'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Exportar Reporte Contable Excel / CSV para el Contador */}
      {exportModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 border border-slate-100">
            <div className="flex items-center justify-between pb-3 border-b mb-4">
              <div className="flex items-center space-x-2">
                <FileSpreadsheet className="w-5 h-5 text-emerald-700" />
                <div>
                  <h3 className="text-base font-black text-slate-900">Reporte Contable DIAN</h3>
                  <p className="text-[11px] text-slate-500">Base 0% (Lubricantes) vs IVA 19%/5% + CUFE</p>
                </div>
              </div>
              <button onClick={() => setExportModalOpen(false)} className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 text-xs">
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: 'this_month', label: 'Este mes' },
                  { id: 'last_month', label: 'Mes anterior' },
                  { id: 'this_year', label: 'Año actual' },
                  { id: 'all', label: 'Todo el historial' },
                ].map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => applyExportPreset(p.id)}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-blue-50 hover:text-blue-700 text-slate-700 font-bold cursor-pointer"
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Desde</label>
                  <input
                    type="date"
                    value={exportRange.date_from}
                    onChange={(e) => setExportRange({ ...exportRange, date_from: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Hasta</label>
                  <input
                    type="date"
                    value={exportRange.date_to}
                    onChange={(e) => setExportRange({ ...exportRange, date_to: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Documentos a Incluir</label>
                <select
                  value={exportRange.move_type}
                  onChange={(e) => setExportRange({ ...exportRange, move_type: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white font-semibold"
                >
                  <option value="all">Todos (Facturas + Notas Crédito + Notas Débito)</option>
                  <option value="out_invoice">Solo Facturas de Venta</option>
                  <option value="out_refund">Solo Notas Crédito</option>
                  <option value="out_debit">Solo Notas Débito</option>
                </select>
              </div>

              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-900">
                El archivo <b>Excel (.xlsx)</b> incluye 2 hojas: <b>Libro Facturación DIAN</b> (con fórmulas de suma y CUFE/CUDE) y <b>Resumen Contable</b> listo para declaración de IVA.
              </div>

              <div className="flex justify-end space-x-2 pt-2 border-t">
                <button
                  type="button"
                  onClick={() => handleDownloadAccountingReport('csv')}
                  className="px-3.5 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 font-bold cursor-pointer"
                >
                  Descargar CSV
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadAccountingReport('xlsx')}
                  className="flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-xs cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>Descargar Excel (.xlsx)</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Configuración DIAN Software Propio */}
      <DianConfigModal
        open={dianModalOpen}
        onClose={() => setDianModalOpen(false)}
        dianConfig={dianConfig}
        setDianConfig={setDianConfig}
        onSaved={(cfg) => {
          setDianConfig(cfg);
          if (selectedInvoice && (!selectedInvoice.dian_stamp || selectedInvoice.dian_stamp.status !== 'accepted')) {
            fetchPreflight(selectedInvoice.id);
          }
        }}
      />

      {/* Modal Creación Directa de Factura */}
      <InvoiceCreateModal
        open={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        onCreated={(newId) => {
          fetchInvoices();
          fetchDianConfig();
          handleSelectInvoice(newId);
        }}
      />

      {/* Modal Nota Crédito / Nota Débito */}
      <CreditDebitNoteModal
        open={noteModalOpen}
        onClose={() => {
          setNoteModalOpen(false);
          setNoteOriginInvoice(null);
        }}
        originInvoice={noteOriginInvoice || selectedInvoice}
        onCreated={(newId) => {
          fetchInvoices();
          fetchDianConfig();
          setNoteOriginInvoice(null);
          handleSelectInvoice(newId);
        }}
      />

      {/* Modal Nueva Compra a Proveedor */}
      <PurchaseCreateModal
        open={purchaseModalOpen}
        onClose={() => setPurchaseModalOpen(false)}
        onCreated={(newId) => {
          fetchPurchases();
          handleSelectInvoice(newId);
        }}
      />
    </div>
  );
}
