export function verifyEmailTemplate(link: string, appLink = link): string {
  return `
<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <title>Verifikasi Email - Tixo</title>
</head>
<body style="font-family: Arial, sans-serif; background: #f5f5f5; padding: 40px;">
  <div style="background: white; padding: 30px; border-radius: 8px; max-width: 500px; margin: 0 auto; box-shadow: 0 2px 8px rgba(0,0,0,0.1);">
    <h2 style="color: #333; margin-top: 0;">Selamat datang di Tixo!</h2>
    <p>Terima kasih telah mendaftar. Klik tombol di bawah untuk memverifikasi alamat email Anda dan mengaktifkan akun Tixo.</p>
    <p style="text-align: center;">
      <a href="${appLink}" style="background: #007bff; color: white; padding: 12px 24px; text-decoration: none; border-radius: 4px; display: inline-block;">Verifikasi Email di Tixo</a>
    </p>
    <p>Jika aplikasi tidak terbuka, <a href="${link}">verifikasi lewat browser</a>.</p>
    <p>Link ini akan kadaluarsa dalam 1 jam.</p>
    <hr style="border: none; border-top: 1px solid #eee; margin: 20px 0;">
    <p style="font-size: 12px; color: #888;">Jika Anda tidak membuat akun Tixo, abaikan email ini.</p>
  </div>
</body>
</html>`;
}

export function resetPasswordTemplate(link: string): string {
  return `
<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <title>Reset Kata Sandi - Tixo</title>
</head>
<body style="font-family: Arial, sans-serif; background: #f5f5f5; padding: 40px;">
  <div style="background: white; padding: 30px; border-radius: 8px; max-width: 500px; margin: 0 auto; box-shadow: 0 2px 8px rgba(0,0,0,0.1);">
    <h2 style="color: #333; margin-top: 0;">Reset Kata Sandi</h2>
    <p>Kami menerima permintaan untuk mereset kata sandi akun Tixo Anda. Klik tombol di bawah untuk melanjutkan.</p>
    <p style="text-align: center;">
      <a href="${link}" style="background: #dc3545; color: white; padding: 12px 24px; text-decoration: none; border-radius: 4px; display: inline-block;">Reset Kata Sandi</a>
    </p>
    <p>Link ini akan kadaluarsa dalam 1 jam.</p>
    <hr style="border: none; border-top: 1px solid #eee; margin: 20px 0;">
    <p style="font-size: 12px; color: #888;">Jika Anda tidak meminta reset kata sandi, abaikan email ini.</p>
  </div>
</body>
</html>`;
}
