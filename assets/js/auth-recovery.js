(() => {
  'use strict';

  const backend = window.KOSPAIBackend;
  const $ = id => document.getElementById(id);
  const recoveryKey = 'kospai.password-recovery-user';
  let recoveryUserId = null;
  let requestBusy = false;
  let updateBusy = false;

  const requestPanel = $('request-panel');
  const updatePanel = $('update-panel');
  const successPanel = $('success-panel');
  const requestFeedback = $('request-feedback');
  const updateFeedback = $('update-feedback');

  $('recovery-year').textContent = new Date().getFullYear();

  function feedback(element, message, isError = false) {
    element.textContent = message;
    element.classList.toggle('error', isError);
  }

  function showRequest() {
    requestPanel.hidden = false;
    updatePanel.hidden = true;
    successPanel.hidden = true;
  }

  function showUpdate() {
    requestPanel.hidden = true;
    updatePanel.hidden = false;
    successPanel.hidden = true;
    $('new-password').focus();
  }

  function cleanCallbackUrl() {
    window.history.replaceState({}, document.title, window.location.pathname);
  }

  function hasCallbackError() {
    const query = new URLSearchParams(window.location.search);
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    return Boolean(query.get('error') || query.get('error_code') || hash.get('error') || hash.get('error_code'));
  }

  async function initialize() {
    if (!backend?.configured) {
      feedback(requestFeedback, 'Supabase belum siap. Periksa konfigurasi dan koneksi internet.', true);
      $('send-reset-link').disabled = true;
      return;
    }

    const callbackError = hasCallbackError();

    // Listen before session read to catch the PKCE PASSWORD_RECOVERY event.
    backend.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY' && session?.user?.id) {
        recoveryUserId = session.user.id;
        sessionStorage.setItem(recoveryKey, recoveryUserId);
        cleanCallbackUrl();
        feedback(updateFeedback, 'Tautan pemulihan terverifikasi. Silakan tentukan password baru.');
        showUpdate();
      }
    });

    try {
      const { session } = await backend.getSessionProfile();
      const storedUserId = sessionStorage.getItem(recoveryKey);
      if (session?.user?.id && storedUserId === session.user.id) {
        recoveryUserId = session.user.id;
        showUpdate();
        return;
      }
      if (storedUserId) sessionStorage.removeItem(recoveryKey);
      showRequest();
      if (callbackError) {
        feedback(requestFeedback, 'Tautan reset tidak valid atau sudah kedaluwarsa. Minta tautan baru.', true);
      }
    } catch (error) {
      console.error('Recovery initialization:', error);
      showRequest();
      feedback(requestFeedback, 'Sesi pemulihan belum dapat diverifikasi. Muat ulang atau minta tautan baru.', true);
    }
  }

  $('request-reset-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (requestBusy) return;

    const email = $('recovery-email').value.trim();
    if (!email) {
      feedback(requestFeedback, 'Masukkan email akun pengurus.', true);
      return;
    }

    requestBusy = true;
    const button = $('send-reset-link');
    button.disabled = true;
    button.textContent = 'Mengirim tautan…';
    feedback(requestFeedback, 'Memproses permintaan pemulihan…');

    try {
      const destination = new URL('reset-password.html', window.location.href);
      destination.search = '';
      destination.hash = '';
      await backend.requestPasswordReset(email, destination.href);
      feedback(
        requestFeedback,
        'Jika email tersebut terdaftar, sistem akan mengirim tautan reset. Periksa Inbox, Spam, atau Promotions. Buka tautan pada browser yang sama dengan browser saat meminta reset.'
      );
      $('request-reset-form').reset();
      button.textContent = 'Permintaan terkirim';
    } catch (error) {
      console.error('Password reset request:', error);
      const status = Number(error?.status || error?.statusCode || 0);
      const code = String(error?.code || '').toLowerCase();
      const message = String(error?.message || '').toLowerCase();
      const rateLimited =
        status === 429 ||
        code.includes('rate_limit') ||
        message.includes('rate limit') ||
        message.includes('too many requests');

      if (rateLimited) {
        feedback(
          requestFeedback,
          'Batas pengiriman email Supabase telah tercapai (HTTP 429). Jangan meminta tautan berulang kali. Layanan email bawaan membatasi seluruh proyek hingga 2 email per jam. Tunggu sampai kuota tersedia kembali atau gunakan custom SMTP yang sudah dikonfigurasi.',
          true
        );
        button.disabled = true;
        button.textContent = 'Batas pengiriman tercapai';
      } else {
        feedback(
          requestFeedback,
          'Permintaan belum dapat diproses. Periksa koneksi dan konfigurasi Supabase, lalu coba kembali nanti.',
          true
        );
        button.disabled = false;
        button.textContent = 'Kirim tautan reset';
      }
    } finally {
      requestBusy = false;
    }
  });

  $('update-password-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (updateBusy) return;

    const password = $('new-password').value;
    const confirmation = $('confirm-password').value;

    if (!recoveryUserId) {
      feedback(updateFeedback, 'Sesi pemulihan tidak ditemukan. Minta tautan reset baru.', true);
      showRequest();
      return;
    }
    if (password.length < 12) {
      feedback(updateFeedback, 'Password baru harus memiliki minimal 12 karakter.', true);
      return;
    }
    if (password !== confirmation) {
      feedback(updateFeedback, 'Konfirmasi password tidak sama.', true);
      return;
    }

    updateBusy = true;
    const button = $('save-new-password');
    button.disabled = true;
    button.textContent = 'Menyimpan password…';
    feedback(updateFeedback, 'Memperbarui password melalui Supabase Auth…');

    try {
      const { session } = await backend.getSessionProfile();
      if (!session?.user?.id || session.user.id !== recoveryUserId) {
        throw new Error('Sesi pemulihan tidak lagi valid. Minta tautan reset baru.');
      }

      await backend.updateOwnPassword(password);
      sessionStorage.removeItem(recoveryKey);
      $('update-password-form').reset();
      requestPanel.hidden = true;
      updatePanel.hidden = true;
      successPanel.hidden = false;
    } catch (error) {
      console.error('Password update:', error);
      feedback(updateFeedback, error.message || 'Password belum dapat diperbarui. Minta tautan reset baru jika sesi kedaluwarsa.', true);
    } finally {
      updateBusy = false;
      button.disabled = false;
      button.textContent = 'Simpan password baru';
    }
  });

  initialize();
})();
