import qrcode from 'qrcode-generator';

window.drawEnrollmentCode = (canvas, email, key, label) => {
  const issuer = encodeURIComponent(label);
  const account = encodeURIComponent(email.trim().toLowerCase());
  const qr = qrcode(0, 'M');
  qr.addData(`otpauth://totp/${issuer}:${account}?secret=${key}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`);
  qr.make();
  const modules = qr.getModuleCount();
  const scale = 6;
  canvas.width = canvas.height = (modules + 8) * scale;
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#000';
  for (let y = 0; y < modules; y++) {
    for (let x = 0; x < modules; x++) {
      if (qr.isDark(y, x)) context.fillRect((x+4)*scale, (y+4)*scale, scale, scale);
    }
  }
};
