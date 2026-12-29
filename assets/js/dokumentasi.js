(() => {
  'use strict';

  const backend = window.KOSPAIBackend;
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const state = { profile: null, canManage: false, albums: [], events: [], activeAlbum: null, editingAlbumId: null, toastTimer: null };
  const els = {
    grid: $('#album-grid'), empty: $('#album-empty'), emptyTitle: $('#album-empty-title'), emptyCopy: $('#album-empty-copy'),
    feedback: $('#docs-feedback'), search: $('#album-search'), category: $('#category-filter'), status: $('#status-filter'),
    create: $('#create-album-open'), emptyCreate: $('#empty-create-album'),
    albumDialog: $('#album-dialog'), albumForm: $('#album-form'), albumError: $('#album-form-error'),
    detailDialog: $('#album-detail-dialog'), detailTitle: $('#detail-title'), detailMeta: $('#detail-meta'),
    mediaGrid: $('#media-grid'), mediaEmpty: $('#media-empty'), mediaInput: $('#media-file-input'),
    uploadOpen: $('#upload-media-open'), uploadStatus: $('#upload-status'), uploadStatusTitle: $('#upload-status-title'),
    uploadPercent: $('#upload-status-percent'), uploadBar: $('#upload-progress-bar'), uploadCopy: $('#upload-status-copy'),
    previewDialog: $('#media-preview-dialog'), previewStage: $('#media-preview-stage'), previewCaption: $('#media-preview-caption'),
    toast: $('#site-toast')
  };

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  }

  function localToday() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function formatDate(value) {
    if (!value) return 'Tanggal belum tersedia';
    const date = new Date(`${value}T00:00:00`);
    return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }).format(date);
  }

  function formatBytes(bytes) {
    const size = Number(bytes) || 0;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(0)} KB`;
    return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  }

  function showToast(message, type = 'success') {
    if (!els.toast) return;
    els.toast.textContent = message;
    els.toast.style.background = type === 'error' ? '#7e352e' : '';
    els.toast.classList.add('visible');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => els.toast.classList.remove('visible'), 3800);
  }

  function setFeedback(message, type = 'info') {
    if (!els.feedback) return;
    els.feedback.hidden = !message;
    els.feedback.classList.toggle('error', type === 'error');
    els.feedback.innerHTML = type === 'loading'
      ? `<span class="docs-spinner"></span>${escapeHtml(message)}`
      : escapeHtml(message);
  }

  function openDialog(dialog) {
    if (!dialog) return;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }

  function closeDialog(dialog) {
    if (!dialog) return;
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
  }

  function getFilteredAlbums() {
    const query = String(els.search?.value || '').trim().toLowerCase();
    const category = String(els.category?.value || '');
    const status = String(els.status?.value || 'active');
    return state.albums.filter(album => {
      if (status !== 'all' && album.status !== status) return false;
      if (category && album.category !== category) return false;
      if (query) {
        const haystack = [album.title, album.category, album.location, album.description].join(' ').toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });
  }

  function renderStats() {
    const active = state.albums.filter(album => album.status === 'active');
    const images = active.reduce((sum, album) => sum + (album.image_count || 0), 0);
    const videos = active.reduce((sum, album) => sum + (album.video_count || 0), 0);
    $('#stat-albums').textContent = String(active.length);
    $('#stat-images').textContent = String(images);
    $('#stat-videos').textContent = String(videos);
  }

  function renderCategoryOptions() {
    const current = els.category.value;
    const categories = [...new Set(state.albums.map(album => album.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'id'));
    els.category.innerHTML = '<option value="">Semua kategori</option>' + categories.map(category => `<option value="${escapeHtml(category)}">${escapeHtml(category)}</option>`).join('');
    if (categories.includes(current)) els.category.value = current;
  }

  async function renderAlbumCards() {
    const albums = getFilteredAlbums();
    els.grid.innerHTML = '';
    els.empty.hidden = albums.length > 0;
    if (!albums.length) {
      const status = els.status.value;
      const search = els.search.value.trim();
      els.emptyTitle.textContent = search ? 'Album tidak ditemukan.' : (status === 'archived' ? 'Belum ada album arsip.' : 'Belum ada album dokumentasi.');
      els.emptyCopy.textContent = search ? 'Coba kata pencarian atau kategori yang berbeda.' : 'Album kegiatan yang dibuat akan tampil di sini.';
      els.emptyCreate.hidden = !state.canManage || status === 'archived';
      return;
    }
    const fragment = document.createDocumentFragment();
    albums.forEach(album => {
      const card = document.createElement('article');
      card.className = 'docs-album-card';
      card.dataset.albumCard = album.id;
      const cover = album.cover;
      const status = album.status === 'archived' ? '<span class="docs-album-status archived">Diarsipkan</span>' : '<span class="docs-album-status">Aktif</span>';
      const managerActions = state.canManage ? `
        <button class="docs-card-action" type="button" data-edit-album="${escapeHtml(album.id)}">Edit</button>
        <button class="docs-card-action" type="button" data-toggle-archive="${escapeHtml(album.id)}">${album.status === 'archived' ? 'Pulihkan' : 'Arsipkan'}</button>
        <button class="docs-card-action danger" type="button" data-delete-album="${escapeHtml(album.id)}">Hapus</button>` : '';
      card.innerHTML = `
        <button class="docs-album-cover" type="button" data-open-album="${escapeHtml(album.id)}" aria-label="Buka album ${escapeHtml(album.title)}">
          ${cover ? `<span class="docs-album-cover-placeholder" data-cover-placeholder>▧</span>` : '<span class="docs-album-cover-placeholder">▧</span>'}
          <span class="docs-cover-label">${album.media_count} MEDIA</span>
        </button>
        <div class="docs-album-body">
          <div class="docs-album-category"><span>${escapeHtml(album.category)}</span>${status}</div>
          <h3>${escapeHtml(album.title)}</h3>
          <p class="docs-album-description">${escapeHtml(album.description || 'Belum ada deskripsi kegiatan.')}</p>
          <div class="docs-album-meta"><span>◷ ${escapeHtml(formatDate(album.event_date))}</span>${album.location ? `<span>⌖ ${escapeHtml(album.location)}</span>` : ''}</div>
          <div class="docs-album-footer"><span class="docs-album-count">${album.image_count || 0} foto · ${album.video_count || 0} video</span><div class="docs-card-actions"><button class="docs-card-action" type="button" data-open-album="${escapeHtml(album.id)}">Buka Album</button>${managerActions}</div></div>
        </div>`;
      fragment.append(card);
    });
    els.grid.append(fragment);

    await Promise.all(albums.map(async album => {
      if (!album.cover) return;
      const card = els.grid.querySelector(`[data-album-card="${CSS.escape(album.id)}"]`);
      const coverButton = card?.querySelector('.docs-album-cover');
      if (!coverButton) return;
      try {
        const url = await backend.createDocumentationMediaUrl(album.cover.storage_path);
        const media = album.cover;
        const element = document.createElement(media.media_type === 'video' ? 'video' : 'img');
        element.src = url;
        element.alt = `Sampul ${album.title}`;
        if (media.media_type === 'video') { element.muted = true; element.playsInline = true; element.preload = 'metadata'; }
        const placeholder = coverButton.querySelector('[data-cover-placeholder]');
        if (placeholder) placeholder.replaceWith(element);
        else coverButton.prepend(element);
      } catch (error) {
        console.warn('Sampul album tidak dapat dimuat:', error);
      }
    }));
  }

  async function refreshAlbums() {
    setFeedback('Memuat album dan metadata media…', 'loading');
    try {
      state.albums = await backend.loadDocumentationAlbums({ includeArchived: true });
      renderStats();
      renderCategoryOptions();
      await renderAlbumCards();
      setFeedback(state.albums.length ? '' : 'Belum ada dokumentasi. Album pertama dapat dibuat oleh Administrator.');
    } catch (error) {
      console.error('Gagal memuat dokumentasi:', error);
      setFeedback(`Dokumentasi belum dapat dimuat: ${error.message || 'Periksa koneksi dan kebijakan Supabase.'}`, 'error');
      els.grid.innerHTML = '';
    }
  }

  function openAlbumForm(album = null) {
    state.editingAlbumId = album?.id || null;
    els.albumForm.reset();
    $('#album-dialog-title').textContent = album ? 'Edit Album.' : 'Buat Album.';
    $('#album-submit').textContent = album ? 'Simpan Perubahan' : 'Simpan Album';
    $('#album-title').value = album?.title || '';
    $('#album-category').value = album?.category || 'Kegiatan';
    $('#album-date').value = album?.event_date || localToday();
    $('#album-location').value = album?.location || '';
    $('#album-description').value = album?.description || '';
    $('#album-event').value = album?.event_id || '';
    els.albumError.hidden = true;
    els.albumError.textContent = '';
    openDialog(els.albumDialog);
    setTimeout(() => $('#album-title').focus(), 50);
  }

  async function loadEventOptions() {
    try {
      state.events = await backend.loadEvents();
      const select = $('#album-event');
      select.innerHTML = '<option value="">Tidak dihubungkan dengan agenda</option>' + state.events.map(event =>
        `<option value="${escapeHtml(event.id)}">${escapeHtml(event.title)} — ${escapeHtml(formatDate(event.startDate))}</option>`
      ).join('');
    } catch (error) {
      console.warn('Agenda tidak dapat dimuat; album tetap dapat dibuat tanpa relasi agenda:', error);
    }
  }

  function getAlbumFormPayload() {
    return {
      title: $('#album-title').value,
      category: $('#album-category').value,
      event_date: $('#album-date').value,
      event_id: $('#album-event').value || null,
      location: $('#album-location').value,
      description: $('#album-description').value
    };
  }

  async function submitAlbum(event) {
    event.preventDefault();
    const submit = $('#album-submit');
    submit.disabled = true;
    els.albumError.hidden = true;
    try {
      const payload = getAlbumFormPayload();
      if (state.editingAlbumId) await backend.updateDocumentationAlbum(state.editingAlbumId, payload);
      else await backend.createDocumentationAlbum(payload);
      closeDialog(els.albumDialog);
      showToast(state.editingAlbumId ? 'Informasi album berhasil diperbarui.' : 'Album kegiatan berhasil dibuat.');
      await refreshAlbums();
    } catch (error) {
      els.albumError.textContent = error.message || 'Album tidak dapat disimpan.';
      els.albumError.hidden = false;
    } finally {
      submit.disabled = false;
    }
  }

  async function openAlbumDetail(albumId) {
    const album = state.albums.find(item => item.id === albumId);
    if (!album) return;
    state.activeAlbum = album;
    els.detailTitle.textContent = album.title;
    els.detailMeta.textContent = `${album.category} · ${formatDate(album.event_date)}${album.location ? ` · ${album.location}` : ''}`;
    $('#album-edit-from-detail').hidden = !state.canManage;
    els.uploadOpen.hidden = !state.canManage || album.status !== 'active';
    $('#detail-media-count').textContent = `${album.media_count || 0} media`;
    els.mediaGrid.innerHTML = '<div class="docs-feedback"><span class="docs-spinner"></span> Memuat media…</div>';
    els.mediaEmpty.hidden = true;
    els.uploadStatus.hidden = true;
    openDialog(els.detailDialog);
    try {
      await renderAlbumMedia(album.id);
    } catch (error) {
      console.error('Gagal memuat media album:', error);
      els.mediaGrid.innerHTML = `<div class=\"docs-feedback error\">Media belum dapat dimuat: ${escapeHtml(error.message || 'Periksa koneksi dan policy Storage.')}</div>`;
      showToast('Isi album belum dapat dimuat.', 'error');
    }
  }

  async function renderAlbumMedia(albumId) {
    const media = await backend.loadDocumentationMedia(albumId);
    if (state.activeAlbum?.id === albumId) {
      state.activeAlbum.media = media;
      state.activeAlbum.media_count = media.length;
      state.activeAlbum.image_count = media.filter(item => item.media_type === 'image').length;
      state.activeAlbum.video_count = media.filter(item => item.media_type === 'video').length;
      state.activeAlbum.cover = media.find(item => item.is_cover) || media.find(item => item.media_type === 'image') || null;
      $('#detail-media-count').textContent = `${media.length} media · ${state.activeAlbum.image_count} foto · ${state.activeAlbum.video_count} video`;
    }
    els.mediaGrid.innerHTML = '';
    els.mediaEmpty.hidden = media.length > 0;
    if (!media.length) return;
    const fragment = document.createDocumentFragment();
    media.forEach(item => {
      const card = document.createElement('article');
      card.className = 'docs-media-card';
      card.dataset.mediaCard = item.id;
      const controls = state.canManage ? `
        <div class="docs-media-actions">
          <button type="button" data-media-caption="${escapeHtml(item.id)}">Caption</button>
          ${item.media_type === 'image' && !item.is_cover ? `<button type="button" data-media-cover="${escapeHtml(item.id)}">Jadikan Sampul</button>` : ''}
          <button type="button" class="danger" data-media-delete="${escapeHtml(item.id)}">Hapus</button>
        </div>` : '';
      card.innerHTML = `
        <button class="docs-media-preview" type="button" data-preview-media="${escapeHtml(item.id)}" aria-label="Pratinjau ${escapeHtml(item.original_name)}">
          <span class="docs-album-cover-placeholder" data-media-placeholder>▧</span>
          <span class="docs-media-kind">${item.media_type === 'video' ? 'VIDEO' : 'FOTO'}</span>
          ${item.is_cover ? '<span class="docs-media-cover">SAMPUL</span>' : ''}
        </button>
        <div class="docs-media-info"><div class="docs-media-name" title="${escapeHtml(item.original_name)}">${escapeHtml(item.original_name)}</div>
        <div class="docs-media-caption">${escapeHtml(item.caption || 'Belum ada caption.')} · ${formatBytes(item.file_size)}</div>${controls}</div>`;
      fragment.append(card);
    });
    els.mediaGrid.append(fragment);
    await Promise.all(media.map(async item => {
      const card = els.mediaGrid.querySelector(`[data-media-card="${CSS.escape(item.id)}"]`);
      const button = card?.querySelector('.docs-media-preview');
      const placeholder = button?.querySelector('[data-media-placeholder]');
      if (!button || !placeholder) return;
      try {
        const url = await backend.createDocumentationMediaUrl(item.storage_path);
        const element = document.createElement(item.media_type === 'video' ? 'video' : 'img');
        element.src = url;
        element.alt = item.original_name;
        if (item.media_type === 'video') { element.muted = true; element.playsInline = true; element.preload = 'metadata'; }
        placeholder.replaceWith(element);
      } catch (error) {
        placeholder.textContent = 'Preview tidak tersedia';
        console.warn('Preview media gagal:', error);
      }
    }));
  }

  async function previewMedia(mediaId) {
    const media = state.activeAlbum?.media?.find(item => item.id === mediaId);
    if (!media) return;
    els.previewStage.innerHTML = '<span class="docs-spinner" aria-label="Memuat pratinjau"></span>';
    els.previewCaption.textContent = media.caption || media.original_name;
    openDialog(els.previewDialog);
    try {
      const url = await backend.createDocumentationMediaUrl(media.storage_path);
      const element = document.createElement(media.media_type === 'video' ? 'video' : 'img');
      element.src = url;
      element.alt = media.original_name;
      if (media.media_type === 'video') { element.controls = true; element.autoplay = false; element.playsInline = true; }
      els.previewStage.replaceChildren(element);
    } catch (error) {
      els.previewStage.textContent = error.message || 'Media tidak dapat dibuka.';
    }
  }

  async function uploadSelectedFiles(files) {
    if (!state.activeAlbum || !state.canManage || !files.length) return;
    const albumId = state.activeAlbum.id;
    const maxFiles = 30;
    if (files.length > maxFiles) {
      showToast(`Maksimal ${maxFiles} file dalam satu proses unggah.`, 'error');
      els.mediaInput.value = '';
      return;
    }

    els.uploadOpen.disabled = true;
    els.mediaInput.disabled = true;
    els.uploadStatus.hidden = false;
    els.uploadStatusTitle.textContent = `Menyiapkan ${files.length} file…`;
    els.uploadPercent.textContent = '0%';
    els.uploadBar.style.width = '0%';
    els.uploadCopy.textContent = 'Menyiapkan koneksi aman ke Storage privat…';

    let succeeded = 0;
    const errors = [];
    const progressByFile = files.map(() => 0);
    const totalBytes = files.reduce((sum, file) => sum + (Number(file.size) || 0), 0) || files.length;

    const updateOverallProgress = () => {
      const transferred = files.reduce((sum, file, index) => sum + file.size * (progressByFile[index] / 100), 0);
      const percent = Math.min(100, Math.round((transferred / totalBytes) * 100));
      els.uploadPercent.textContent = `${percent}%`;
      els.uploadBar.style.width = `${percent}%`;
    };

    try {
      // Sengaja tetap satu per satu agar stabil pada koneksi dan kuota Storage Free.
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index];
        progressByFile[index] = 0;
        els.uploadStatusTitle.textContent = `Mengunggah ${index + 1}/${files.length}: ${file.name}`;
        els.uploadCopy.textContent = `${formatBytes(file.size)} · Mengirim berkas ke Storage privat…`;
        updateOverallProgress();
        try {
          await backend.uploadDocumentationMedia(albumId, file, {
            sortOrder: (state.activeAlbum?.media?.length || 0) + index,
            onProgress: percent => {
              progressByFile[index] = Math.max(0, Math.min(100, Number(percent) || 0));
              updateOverallProgress();
            },
            onStage: stage => {
              if (stage === 'uploading') {
                els.uploadCopy.textContent = `${formatBytes(file.size)} · Mengirim berkas ke Storage privat…`;
              } else if (stage === 'saving') {
                progressByFile[index] = 100;
                updateOverallProgress();
                els.uploadStatusTitle.textContent = `Menyimpan metadata ${index + 1}/${files.length}…`;
                els.uploadCopy.textContent = 'File sudah terkirim. Sedang menyimpan informasi file ke database…';
              } else if (stage === 'complete') {
                progressByFile[index] = 100;
                updateOverallProgress();
              }
            }
          });
          succeeded += 1;
          progressByFile[index] = 100;
          updateOverallProgress();
        } catch (error) {
          progressByFile[index] = 0;
          updateOverallProgress();
          errors.push(`${file.name}: ${error.message || 'Gagal diunggah'}`);
        }
      }
    } finally {
      els.mediaInput.value = '';
      els.uploadOpen.disabled = false;
      els.mediaInput.disabled = false;
    }

    const finalPercent = Math.round((succeeded / files.length) * 100);
    els.uploadPercent.textContent = `${finalPercent}%`;
    els.uploadBar.style.width = `${finalPercent}%`;
    els.uploadStatusTitle.textContent = `${succeeded} dari ${files.length} file berhasil diunggah`;
    els.uploadCopy.textContent = errors.length
      ? errors.slice(0, 3).join(' | ')
      : 'Semua file berhasil disimpan ke Storage privat.';

    await refreshAlbums();
    try {
      if (state.activeAlbum?.id === albumId) await renderAlbumMedia(albumId);
    } catch (error) {
      console.error('Refresh media setelah upload gagal:', error);
      els.mediaGrid.innerHTML = `<div class=\"docs-feedback error\">Media berhasil diunggah, tetapi daftar belum dapat dimuat: ${escapeHtml(error.message)}</div>`;
    }
    if (errors.length) showToast(`${succeeded} file berhasil, ${errors.length} gagal. Periksa keterangan upload.`, 'error');
    else showToast(`${succeeded} file berhasil diunggah.`);
  }

  async function handleGridClick(event) {
    const target = event.target.closest('button');
    if (!target) return;
    const openId = target.dataset.openAlbum;
    if (openId) { await openAlbumDetail(openId); return; }
    const editId = target.dataset.editAlbum;
    if (editId) {
      const album = state.albums.find(item => item.id === editId);
      if (album) openAlbumForm(album);
      return;
    }
    const toggleId = target.dataset.toggleArchive;
    if (toggleId) {
      const album = state.albums.find(item => item.id === toggleId);
      if (!album) return;
      const next = album.status === 'archived' ? 'active' : 'archived';
      const verb = next === 'archived' ? 'mengarsipkan' : 'memulihkan';
      if (!window.confirm(`Yakin ingin ${verb} album “${album.title}”?`)) return;
      try {
        await backend.setDocumentationAlbumStatus(toggleId, next);
        showToast(next === 'archived' ? 'Album berhasil diarsipkan.' : 'Album berhasil dipulihkan.');
        await refreshAlbums();
      } catch (error) { showToast(error.message || 'Status album gagal diperbarui.', 'error'); }
      return;
    }
    const deleteId = target.dataset.deleteAlbum;
    if (deleteId) {
      const album = state.albums.find(item => item.id === deleteId);
      if (!album || !window.confirm(`Hapus permanen album “${album.title}” beserta ${album.media_count || 0} file? Tindakan ini tidak dapat dibatalkan.`)) return;
      try {
        const result = await backend.deleteDocumentationAlbum(deleteId);
        showToast(`Album dihapus. ${result.deletedMedia} file ikut dibersihkan.`);
        await refreshAlbums();
      } catch (error) { showToast(error.message || 'Album gagal dihapus.', 'error'); }
    }
  }

  async function handleMediaGridClick(event) {
    const target = event.target.closest('button');
    if (!target) return;
    if (target.dataset.previewMedia) { await previewMedia(target.dataset.previewMedia); return; }
    if (target.dataset.mediaCaption) {
      const id = target.dataset.mediaCaption;
      const media = state.activeAlbum?.media?.find(item => item.id === id);
      if (!media) return;
      const caption = window.prompt('Masukkan caption foto/video (maksimal 1.000 karakter):', media.caption || '');
      if (caption === null) return;
      try {
        await backend.updateDocumentationMedia(id, { caption });
        await renderAlbumMedia(state.activeAlbum.id);
        showToast('Caption media berhasil diperbarui.');
      } catch (error) { showToast(error.message || 'Caption gagal diperbarui.', 'error'); }
      return;
    }
    if (target.dataset.mediaCover) {
      try {
        await backend.updateDocumentationMedia(target.dataset.mediaCover, { is_cover: true });
        await refreshAlbums();
        await renderAlbumMedia(state.activeAlbum.id);
        showToast('Sampul album berhasil diperbarui.');
      } catch (error) { showToast(error.message || 'Sampul gagal diperbarui.', 'error'); }
      return;
    }
    if (target.dataset.mediaDelete) {
      const media = state.activeAlbum?.media?.find(item => item.id === target.dataset.mediaDelete);
      if (!media || !window.confirm(`Hapus file “${media.original_name}” dari album?`)) return;
      try {
        await backend.deleteDocumentationMedia(media.id);
        await refreshAlbums();
        await renderAlbumMedia(state.activeAlbum.id);
        showToast('Media berhasil dihapus.');
      } catch (error) { showToast(error.message || 'Media gagal dihapus.', 'error'); }
    }
  }

  async function init() {
    if (!backend?.configured) {
      setFeedback('Koneksi Supabase belum siap. Periksa konfigurasi dan jaringan, lalu muat ulang halaman.', 'error');
      return;
    }
    try {
      const { session, profile } = await backend.getSessionProfile();
      if (!session?.user || !profile) {
        setFeedback('Sesi anggota tidak ditemukan. Silakan login kembali.', 'error');
        return;
      }
      state.profile = profile;
      state.canManage = ['admin', 'editor'].includes(String(profile.role || '').toLowerCase());
      els.create.hidden = !state.canManage;
      els.emptyCreate.hidden = !state.canManage;
      await loadEventOptions();
      await refreshAlbums();
    } catch (error) {
      console.error('Inisialisasi Dokumentasi gagal:', error);
      setFeedback(error.message || 'Dokumentasi tidak dapat diinisialisasi.', 'error');
    }
  }

  els.create.addEventListener('click', () => openAlbumForm());
  els.emptyCreate.addEventListener('click', () => openAlbumForm());
  els.albumForm.addEventListener('submit', submitAlbum);
  els.grid.addEventListener('click', handleGridClick);
  els.mediaGrid.addEventListener('click', handleMediaGridClick);
  els.search.addEventListener('input', () => renderAlbumCards());
  els.category.addEventListener('change', () => renderAlbumCards());
  els.status.addEventListener('change', () => renderAlbumCards());
  els.uploadOpen.addEventListener('click', () => els.mediaInput.click());
  els.mediaInput.addEventListener('change', () => uploadSelectedFiles([...els.mediaInput.files]));
  $('#album-edit-from-detail').addEventListener('click', () => {
    const album = state.activeAlbum;
    if (!album) return;
    closeDialog(els.detailDialog);
    openAlbumForm(album);
  });
  $$('[data-close-dialog]').forEach(button => button.addEventListener('click', () => closeDialog(document.getElementById(button.dataset.closeDialog))));
  [els.albumDialog, els.detailDialog, els.previewDialog].forEach(dialog => dialog.addEventListener('click', event => {
    if (event.target === dialog) closeDialog(dialog);
  }));
  els.detailDialog.addEventListener('close', () => { state.activeAlbum = null; });
  els.previewDialog.addEventListener('close', () => { els.previewStage.replaceChildren(); });

  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible' || !state.activeAlbum || !els.detailDialog.open) return;
    try { await renderAlbumMedia(state.activeAlbum.id); } catch (error) { console.warn('Refresh media setelah tab aktif gagal:', error); }
  });

  document.addEventListener('DOMContentLoaded', init, { once: true });
})();
