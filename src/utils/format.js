function formatVnd(amount) {
  const num = Number(amount || 0);
  return num.toLocaleString('vi-VN') + ' đ';
}

function formatDateTime(dateInput) {
  if (!dateInput) return '';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function formatTime(dateInput) {
  if (!dateInput) return '';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}

function formatDate(dateInput) {
  if (!dateInput) return '';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function formatDateInput(dateInput) {
  if (!dateInput) return '';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDuration(minutes) {
  const m = Number(minutes || 0);
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (h === 0) return `${rem} phút`;
  if (rem === 0) return `${h} giờ`;
  return `${h} giờ ${rem} phút`;
}

function vehicleTypeLabel(type) {
  const map = {
    sleeper: 'Giường nằm',
    limousine: 'Limousine VIP',
    seater: 'Ghế ngồi',
  };
  return map[type] || type;
}

function tripStatusBadge(status) {
  const map = {
    draft: { label: 'Bản nháp', cls: 'bg-secondary' },
    active: { label: 'Đang mở bán', cls: 'bg-success' },
    departed: { label: 'Đã xuất bến', cls: 'bg-info text-dark' },
    completed: { label: 'Hoàn thành', cls: 'bg-primary' },
    cancelled: { label: 'Đã hủy', cls: 'bg-danger' },
  };
  return map[status] || { label: status, cls: 'bg-secondary' };
}

function bookingStatusBadge(status) {
  const map = {
    pending: { label: 'Chờ thanh toán', cls: 'bg-warning text-dark' },
    paid: { label: 'Đã thanh toán', cls: 'bg-success' },
    checked_in: { label: 'Đã soát vé', cls: 'bg-primary' },
    expired: { label: 'Hết hạn giữ ghế', cls: 'bg-secondary' },
    cancelled: { label: 'Đã hủy', cls: 'bg-danger' },
  };
  return map[status] || { label: status, cls: 'bg-secondary' };
}

function roleLabel(role) {
  const map = {
    admin: 'Quản trị viên',
    staff: 'Nhân viên bến xe',
    customer: 'Khách hàng',
    guest: 'Khách vãng lai',
  };
  return map[role] || role;
}

function slugify(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function generateBookingCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = 'VB';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function generateTicketCode(bookingCode, seatCode) {
  const rand = Math.floor(100 + Math.random() * 900);
  return `TK-${bookingCode}-${seatCode}-${rand}`;
}

function extractSeatCodes(layoutJson) {
  const layout = typeof layoutJson === 'string' ? JSON.parse(layoutJson) : layoutJson;
  const seats = [];
  if (!layout || !Array.isArray(layout.decks)) return seats;
  for (const deck of layout.decks) {
    for (const row of deck.rows || []) {
      for (const cell of row) {
        if (cell && typeof cell === 'string') {
          seats.push(cell);
        }
      }
    }
  }
  return seats;
}

module.exports = {
  formatVnd,
  formatDateTime,
  formatTime,
  formatDate,
  formatDateInput,
  formatDuration,
  vehicleTypeLabel,
  tripStatusBadge,
  bookingStatusBadge,
  roleLabel,
  slugify,
  generateBookingCode,
  generateTicketCode,
  extractSeatCodes,
};
