const refInputEl = document.getElementById('refInput');
const receiptCardEl = document.getElementById('receiptCard');
const lookupErrorEl = document.getElementById('lookupError');

function formatIdr(value) {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Number(value || 0));
}

const REFRESH_MS = 5000;
const MAX_REFRESH = 360;
let refreshTimer;

function snText(tx) {
  if (tx.sn) return tx.sn;
  if (tx.status === 'unpaid') return 'Belum dibayar. Produk dikirim setelah pembayaran diterima.';
  if (tx.status === 'refunded') return 'Transaksi gagal. Dana sudah dikembalikan.';
  if (tx.status === 'failed') return 'Transaksi gagal. Hubungi toko dengan nomor invoice ini untuk pengembalian dana.';
  return 'Menunggu SN dari provider...';
}

function renderPayment(tx) {
  const canPay = tx.status === 'unpaid';
  document.getElementById('payForm').classList.toggle('hidden', !canPay || Boolean(tx.payment));
  document.getElementById('payOpen').classList.toggle('hidden', !canPay || !tx.payment);
  document.getElementById('payBtn').textContent = `Bayar ${formatIdr(tx.sell_price)}`;
  if (!tx.payment) return;
  document.getElementById('payLink').href = tx.payment.checkout_url;
  document.getElementById('payUntil').textContent = `${new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit',
  }).format(new Date(tx.payment.expires_at))} WIB`;
}

/** Perbarui sendiri selama pembayaran atau pengiriman masih ditunggu. */
function scheduleRefresh(tx, count) {
  clearTimeout(refreshTimer);
  if (count >= MAX_REFRESH || !(tx.payment || tx.status === 'processing')) return;
  const timer = setTimeout(async () => {
    if (document.hidden) return scheduleRefresh(tx, count);
    const latest = await loadInvoice(tx.ref_id).catch(() => tx);
    // Pengunjung bisa sudah membuka invoice lain selama permintaan ini berjalan
    if (timer !== refreshTimer) return;
    renderInvoice(latest);
    scheduleRefresh(latest, count + 1);
  }, REFRESH_MS);
  refreshTimer = timer;
}

async function loadInvoice(refId) {
  const res = await fetch(`/api/orders/${encodeURIComponent(refId)}`);
  const json = await res.json();
  if (!json.ok) throw new Error(json.error || 'Invoice tidak ditemukan');
  return json.data;
}

async function fetchInvoice(refId) {
  clearTimeout(refreshTimer);
  refreshTimer = null;
  lookupErrorEl.classList.add('hidden');
  receiptCardEl.classList.add('hidden');

  try {
    const tx = await loadInvoice(refId);
    renderInvoice(tx);
    scheduleRefresh(tx, 0);
  } catch (err) {
    lookupErrorEl.textContent = err.message;
    lookupErrorEl.classList.remove('hidden');
  }
}

function renderInvoice(tx) {
  document.getElementById('rRefId').textContent = tx.ref_id;
  const statusEl = document.getElementById('rStatus');
  statusEl.textContent = tx.status;
  statusEl.className = `badge ${tx.status}`;

  document.getElementById('rProduct').textContent = tx.product_name || tx.buyer_sku_code;
  document.getElementById('rCustomerNo').textContent = tx.customer_no;
  document.getElementById('rCustomerName').textContent = tx.customer_name || '-';
  document.getElementById('rSellPrice').textContent = formatIdr(tx.sell_price);
  document.getElementById('rMessage').textContent = tx.provider_message || '-';
  document.getElementById('rSn').textContent = snText(tx);
  document.getElementById('copySnBtn').classList.toggle('hidden', !tx.sn);
  renderPayment(tx);
  receiptCardEl.classList.remove('hidden');
}

document.getElementById('lookupForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const ref = refInputEl.value.trim();
  if (ref) fetchInvoice(ref);
});

document.getElementById('payForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const button = document.getElementById('payBtn');
  const errorEl = document.getElementById('payError');
  const refId = document.getElementById('rRefId').textContent;
  errorEl.classList.add('hidden');
  button.disabled = true;

  try {
    const res = await fetch(`/api/orders/${encodeURIComponent(refId)}/payment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: document.getElementById('payName').value,
        contact: document.getElementById('payContact').value,
      }),
    });
    const json = await res.json();
    if (!json.ok) throw new Error(json.error || 'Pembayaran belum bisa dibuat');
    if (json.data.paid) await fetchInvoice(refId);
    else window.location.href = json.data.checkout_url;
  } catch (err) {
    errorEl.textContent = err.message;
    errorEl.classList.remove('hidden');
  } finally {
    button.disabled = false;
  }
});

document.getElementById('copySnBtn').addEventListener('click', async () => {
  const sn = document.getElementById('rSn').textContent;
  await navigator.clipboard.writeText(sn);
  alert('SN berhasil disalin.');
});

document.getElementById('printBtn').addEventListener('click', () => window.print());

const initialRef = new URLSearchParams(window.location.search).get('ref');
if (initialRef) {
  refInputEl.value = initialRef;
  fetchInvoice(initialRef);
}
