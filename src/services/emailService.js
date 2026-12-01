const nodemailer = require('nodemailer');
const { query } = require('../db/pool');

function createTransporter() {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || 1025);
  if (!host) return null;
  const cfg = {
    host,
    port,
    secure: port === 465,
  };
  if (process.env.SMTP_USER) {
    cfg.auth = {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS || '',
    };
  }
  return nodemailer.createTransport(cfg);
}

async function sendEmail({ to, subject, html, emailType = 'general' }) {
  const from = process.env.SMTP_FROM || 'ViệtBus Express <no-reply@vietbus.vn>';
  let status = 'logged';
  const transporter = createTransporter();

  if (transporter) {
    try {
      await transporter.sendMail({ from, to, subject, html });
      status = 'sent';
    } catch (err) {
      // Trong môi trường local không bật SMTP/Mailpit, vẫn lưu vào email_logs để demo không gián đoạn
      status = 'logged_fallback';
    }
  }

  await query(
    `INSERT INTO email_logs (to_email, subject, html_body, email_type, status)
     VALUES ($1, $2, $3, $4, $5)`,
    [to, subject, html, emailType, status]
  );

  return { status };
}

async function sendVerificationEmail(user, token) {
  const baseUrl = process.env.APP_URL || 'http://localhost:3000';
  const verifyUrl = `${baseUrl}/auth/verify-email/${token}`;
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;border:1px solid #e5e7eb;border-radius:10px;padding:24px;">
      <h2 style="color:#0d6efd;">ViệtBus Express — Xác thực tài khoản</h2>
      <p>Xin chào <strong>${user.full_name}</strong>,</p>
      <p>Cảm ơn bạn đã đăng ký tài khoản tại ViệtBus Express. Vui lòng nhấn vào nút bên dưới để xác thực địa chỉ email của bạn (liên kết có hiệu lực trong 24 giờ):</p>
      <p style="margin:24px 0;">
        <a href="${verifyUrl}" style="background:#0d6efd;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none;font-weight:bold;">Xác thực email ngay</a>
      </p>
      <p style="font-size:13px;color:#6c757d;">Hoặc sao chép liên kết: <a href="${verifyUrl}">${verifyUrl}</a></p>
    </div>
  `;
  return sendEmail({
    to: user.email,
    subject: '[ViệtBus Express] Xác thực địa chỉ email tài khoản',
    html,
    emailType: 'verification',
  });
}

async function sendPasswordResetEmail(user, token) {
  const baseUrl = process.env.APP_URL || 'http://localhost:3000';
  const resetUrl = `${baseUrl}/auth/reset-password/${token}`;
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;border:1px solid #e5e7eb;border-radius:10px;padding:24px;">
      <h2 style="color:#0d6efd;">ViệtBus Express — Đặt lại mật khẩu</h2>
      <p>Xin chào <strong>${user.full_name}</strong>,</p>
      <p>Bạn vừa yêu cầu đặt lại mật khẩu. Nhấn vào liên kết dưới đây (hiệu lực 1 giờ):</p>
      <p style="margin:24px 0;">
        <a href="${resetUrl}" style="background:#dc3545;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none;font-weight:bold;">Đặt lại mật khẩu</a>
      </p>
      <p style="font-size:13px;color:#6c757d;">Liên kết: <a href="${resetUrl}">${resetUrl}</a></p>
    </div>
  `;
  return sendEmail({
    to: user.email,
    subject: '[ViệtBus Express] Yêu cầu đặt lại mật khẩu',
    html,
    emailType: 'password_reset',
  });
}

async function sendETicketEmail(booking, trip, tickets) {
  const baseUrl = process.env.APP_URL || 'http://localhost:3000';
  const ticketUrl = `${baseUrl}/tickets/${booking.booking_code}`;
  const fmt = require('../utils/format');
  const seatList = tickets.map((t) => `${t.seat_code} (${t.ticket_code})`).join(', ');
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:620px;margin:auto;border:1px solid #d1e7dd;border-radius:10px;padding:24px;">
      <h2 style="color:#198754;">Vé điện tử ViệtBus Express — ${booking.booking_code}</h2>
      <p>Xin chào <strong>${booking.contact_name}</strong>,</p>
      <p>Đặt vé của bạn đã được thanh toán thành công!</p>
      <ul>
        <li><strong>Mã đặt chỗ:</strong> ${booking.booking_code}</li>
        <li><strong>Tuyến đường:</strong> ${trip.route_name}</li>
        <li><strong>Giờ khởi hành:</strong> ${fmt.formatDateTime(trip.departure_time)}</li>
        <li><strong>Xe / Biển số:</strong> ${trip.bus_name} (${trip.license_plate})</li>
        <li><strong>Ghế & Mã vé:</strong> ${seatList}</li>
        <li><strong>Tổng thanh toán:</strong> ${fmt.formatVnd(booking.total_amount)}</li>
      </ul>
      <p style="margin:20px 0;">
        <a href="${ticketUrl}" style="background:#198754;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none;font-weight:bold;">Xem vé điện tử & Mã QR</a>
      </p>
      <p style="font-size:13px;color:#6c757d;">Vui lòng có mặt tại điểm đón trước giờ xuất bến ít nhất 20 phút.</p>
    </div>
  `;
  return sendEmail({
    to: booking.contact_email,
    subject: `[ViệtBus Express] Vé điện tử #${booking.booking_code} - ${trip.route_name}`,
    html,
    emailType: 'eticket',
  });
}

async function sendCancellationEmail(booking, reason) {
  const fmt = require('../utils/format');
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;border:1px solid #f8d7da;border-radius:10px;padding:24px;">
      <h2 style="color:#dc3545;">Thông báo hủy vé — ${booking.booking_code}</h2>
      <p>Xin chào <strong>${booking.contact_name}</strong>,</p>
      <p>Đơn đặt chỗ <strong>${booking.booking_code}</strong> đã được hủy.</p>
      <p><strong>Lý do:</strong> ${reason || 'Theo yêu cầu của hành khách'}</p>
      <p><strong>Số tiền hoàn lại:</strong> ${fmt.formatVnd(booking.refund_amount || 0)}</p>
    </div>
  `;
  return sendEmail({
    to: booking.contact_email,
    subject: `[ViệtBus Express] Xác nhận hủy vé #${booking.booking_code}`,
    html,
    emailType: 'cancellation',
  });
}

module.exports = {
  sendEmail,
  sendVerificationEmail,
  sendPasswordResetEmail,
  sendETicketEmail,
  sendCancellationEmail,
};
