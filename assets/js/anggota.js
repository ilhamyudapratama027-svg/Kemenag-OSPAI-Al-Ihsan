(() => {
  'use strict';

  const backend = window.KOSPAIBackend;
  const client = backend?.client;
  const BUCKET = 'division-member-photos';
  const MAX_PHOTO_SIZE = 5 * 1024 * 1024;
  const MIME_EXTENSIONS = Object.freeze({
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp'
  });

  const $ = id => document.getElementById(id);
  const el = {
    add: $('member-add-button'),
    search: $('member-search'),
    count: $('member-count'),
    feedback: $('members-feedback'),
    grid: $('members-grid'),
    empty: $('members-empty'),
    emptyTitle: $('members-empty-title'),
    emptyCopy: $('members-empty-copy'),
    dialog: $('member-dialog'),
    form: $('member-form'),
    dialogTitle: $('member-dialog-title'),
    close: $('member-dialog-close'),
    cancel: $('member-cancel'),
    fullName: $('member-full-name'),
    position: $('member-position'),
    instagram: $('member-instagram'),
    bio: $('member-bio'),
    sortOrder: $('member-sort-order'),
    photo: $('member-photo'),
    photoPreview: $('member-photo-preview'),
    photoCopy: $('member-photo-copy'),
    formError: $('member-form-error'),
    save: $('member-save')
  };

  const state = {
    profile: null,
    session: null,
    canManage: false,
    members: [],
    photoUrls: new Map(),
    editingId: null,
    editingPhotoPath: null,
    previewObjectUrl: null,
    busy: false
  };

  function makeElement(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function setFeedback(message, type = '') {
    el.feedback.textContent = message || '';
    el.feedback.hidden = !message;
    el.feedback.classList.toggle('is-error', type === 'error');
    el.feedback.classList.toggle('is-success', type === 'success');
  }

  function setFormError(message) {
    el.formError.textContent = message || '';
    el.formError.hidden = !message;
  }

  function initials(fullName) {
    return String(fullName || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(part => Array.from(part)[0]?.toLocaleUpperCase('id-ID') || '')
      .join('') || 'A';
  }

  function normalizeInstagram(value) {
    const raw = String(value || '').trim();
    if (!raw) return null;

    let candidate = raw.replace(/^@/, '');
    if (!candidate.includes('://')) {
      candidate = 'https://www.instagram.com/' + candidate;
    }

    let url;
    try {
      url = new URL(candidate);
    } catch {
      throw new Error('Tautan Instagram tidak valid. Masukkan @username atau tautan profil Instagram.');
    }

    const host = url.hostname.toLowerCase();
    const parts = url.pathname.split('/').filter(Boolean);
    if (
      url.protocol !== 'https:' ||
      !['instagram.com', 'www.instagram.com'].includes(host) ||
      parts.length !== 1 ||
      !/^[A-Za-z0-9._]{1,30}$/.test(parts[0]) ||
      url.search || url.hash
    ) {
      throw new Error('Gunakan tautan profil Instagram yang valid, misalnya https://www.instagram.com/username/.');
    }

    return 'https://www.instagram.com/' + parts[0] + '/';
  }

  async function validatePhoto(file) {
    if (!file) throw new Error('Pilih foto anggota terlebih dahulu.');
    const extension = MIME_EXTENSIONS[file.type];
    if (!extension) throw new Error('Format foto harus JPG, PNG, atau WebP.');
    if (file.size <= 0 || file.size > MAX_PHOTO_SIZE) {
      throw new Error('Ukuran foto harus lebih dari 0 dan maksimal 5 MiB.');
    }

    const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    const isJpeg = file.type === 'image/jpeg'
      && bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const isPng = file.type === 'image/png'
      && bytes.length >= 8
      && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e
      && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a
      && bytes[6] === 0x1a && bytes[7] === 0x0a;
    const isWebp = file.type === 'image/webp'
      && bytes.length >= 12
      && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF'
      && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP';

    if (!isJpeg && !isPng && !isWebp) {
      throw new Error('Isi file tidak sesuai dengan format gambar yang dipilih.');
    }
    return { extension };
  }

  async function createPhotoUrl(path) {
    if (!path) return null;
    const cached = state.photoUrls.get(path);
    if (cached && cached.expiresAt > Date.now() + 30000) return cached.url;

    const { data, error } = await client.storage.from(BUCKET).createSignedUrl(path, 600);
    if (error) throw error;
    if (!data?.signedUrl) throw new Error('Tautan foto anggota tidak berhasil dibuat.');

    state.photoUrls.set(path, {
      url: data.signedUrl,
      expiresAt: Date.now() + 570000
    });
    return data.signedUrl;
  }

  function releasePreviewObjectUrl() {
    if (state.previewObjectUrl) {
      URL.revokeObjectURL(state.previewObjectUrl);
      state.previewObjectUrl = null;
    }
  }

  function showPhotoPreview(url, alt = 'Pratinjau foto anggota') {
    if (!url) {
      el.photoPreview.removeAttribute('src');
      el.photoPreview.hidden = true;
      return;
    }
    el.photoPreview.src = url;
    el.photoPreview.alt = alt;
    el.photoPreview.hidden = false;
  }

  function renderMembers() {
    const query = String(el.search.value || '').trim().toLocaleLowerCase('id-ID');
    const filtered = state.members.filter(member => {
      if (!query) return true;
      const searchable = [
        member.full_name,
        member.position,
        member.bio,
        member.instagram_url
      ].join(' ').toLocaleLowerCase('id-ID');
      return searchable.includes(query);
    });

    el.grid.replaceChildren();
    el.count.textContent = query
      ? filtered.length + ' dari ' + state.members.length + ' anggota'
      : state.members.length + ' anggota';

    el.empty.hidden = filtered.length > 0;
    if (!filtered.length) {
      el.emptyTitle.textContent = state.members.length
        ? 'Anggota tidak ditemukan.'
        : 'Belum ada data anggota.';
      el.emptyCopy.textContent = state.members.length
        ? 'Coba kata pencarian nama atau jabatan yang berbeda.'
        : (state.canManage
          ? 'Gunakan tombol Tambah Anggota untuk memasukkan profil anggota pertama.'
          : 'Profil anggota akan ditampilkan setelah dimasukkan oleh pengurus.');
      return;
    }

    const fragment = document.createDocumentFragment();
    filtered.forEach(member => {
      const card = makeElement('article', 'member-card');
      const photoWrap = makeElement('div', 'member-photo-wrap');
      const photoUrl = state.photoUrls.get(member.photo_path)?.url;

      if (photoUrl) {
        const image = makeElement('img', 'member-photo');
        image.src = photoUrl;
        image.alt = 'Foto ' + member.full_name;
        image.loading = 'lazy';
        image.decoding = 'async';
        image.addEventListener('error', () => {
          const fallback = makeElement('div', 'member-photo-fallback', initials(member.full_name));
          image.replaceWith(fallback);
        }, { once: true });
        photoWrap.append(image);
      } else {
        photoWrap.append(makeElement('div', 'member-photo-fallback', initials(member.full_name)));
      }

      const body = makeElement('div', 'member-card-body');
      body.append(
        makeElement('span', 'member-position', member.position),
        makeElement('h3', 'member-name', member.full_name),
        makeElement('p', 'member-bio', member.bio || 'Anggota Kementerian Keagamaan OSPAI.')
      );

      if (member.instagram_url) {
        const link = makeElement('a', 'member-instagram', '↗ Instagram');
        link.href = member.instagram_url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.setAttribute('aria-label', 'Buka Instagram ' + member.full_name);
        body.append(link);
      }

      card.append(photoWrap, body);

      if (state.canManage) {
        const actions = makeElement('div', 'member-card-actions');
        const edit = makeElement('button', '', 'Edit');
        edit.type = 'button';
        edit.dataset.action = 'edit';
        edit.dataset.id = member.id;

        const remove = makeElement('button', 'is-danger', 'Hapus');
        remove.type = 'button';
        remove.dataset.action = 'delete';
        remove.dataset.id = member.id;

        actions.append(edit, remove);
        card.append(actions);
      }

      fragment.append(card);
    });
    el.grid.append(fragment);
  }

  async function loadMembers() {
    setFeedback('Memuat data anggota dari Supabase...');
    const { data, error } = await client.from('division_members')
      .select('id,full_name,position,bio,instagram_url,photo_path,sort_order,is_active,created_at,updated_at')
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
      .order('full_name', { ascending: true });

    if (error) throw error;
    state.members = Array.isArray(data) ? data : [];

    const photoResults = await Promise.all(state.members.map(async member => {
      try {
        await createPhotoUrl(member.photo_path);
      } catch (error) {
        console.warn('Foto anggota tidak dapat dimuat:', member.id, error);
        state.photoUrls.delete(member.photo_path);
      }
    }));

    renderMembers();
    setFeedback(
      state.members.length
        ? 'Data anggota berhasil dimuat.'
        : (state.canManage ? 'Belum ada profil anggota. Tambahkan profil pertama.' : 'Belum ada profil anggota yang dapat ditampilkan.'),
      'success'
    );
  }

  function clearForm() {
    releasePreviewObjectUrl();
    state.editingId = null;
    state.editingPhotoPath = null;
    el.form.reset();
    el.sortOrder.value = '100';
    el.dialogTitle.textContent = 'Tambah Anggota.';
    el.save.textContent = 'Simpan Anggota';
    el.photo.required = true;
    el.photoCopy.textContent = 'Foto wajib dipilih ketika menambahkan anggota baru.';
    showPhotoPreview(null);
    setFormError('');
  }

  function openCreateDialog() {
    if (!state.canManage || state.busy) return;
    clearForm();
    el.dialog.showModal();
  }

  async function openEditDialog(member) {
    if (!state.canManage || !member || state.busy) return;
    clearForm();
    state.editingId = member.id;
    state.editingPhotoPath = member.photo_path;
    el.dialogTitle.textContent = 'Edit Profil Anggota.';
    el.save.textContent = 'Simpan Perubahan';
    el.fullName.value = member.full_name || '';
    el.position.value = member.position || '';
    el.instagram.value = member.instagram_url || '';
    el.bio.value = member.bio || '';
    el.sortOrder.value = String(member.sort_order ?? 100);
    el.photo.required = false;
    el.photoCopy.textContent = 'Pilih foto baru hanya jika ingin mengganti foto saat ini.';
    try {
      showPhotoPreview(await createPhotoUrl(member.photo_path), 'Foto saat ini: ' + member.full_name);
    } catch (error) {
      console.warn('Pratinjau foto saat ini tidak tersedia:', error);
    }
    el.dialog.showModal();
  }

  async function uploadPhoto(file) {
    const { extension } = await validatePhoto(file);
    const path = 'members/' + crypto.randomUUID() + '.' + extension;
    const { error } = await client.storage.from(BUCKET).upload(path, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: file.type
    });
    if (error) throw error;
    return path;
  }

  async function saveMember(event) {
    event.preventDefault();
    if (!state.canManage || state.busy) return;

    const fullName = el.fullName.value.trim();
    const position = el.position.value.trim();
    if (fullName.length < 2 || position.length < 2) {
      setFormError('Nama lengkap dan jabatan wajib diisi minimal dua karakter.');
      return;
    }

    let instagramUrl;
    try {
      instagramUrl = normalizeInstagram(el.instagram.value);
    } catch (error) {
      setFormError(error.message);
      return;
    }

    const wasEditing = Boolean(state.editingId);
    const file = el.photo.files?.[0] || null;
    if (!state.editingId && !file) {
      setFormError('Pilih foto anggota untuk profil baru.');
      return;
    }

    const sortOrder = Number(el.sortOrder.value);
    if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 10000) {
      setFormError('Urutan tampil harus berupa angka bulat antara 0 dan 10.000.');
      return;
    }

    state.busy = true;
    el.save.disabled = true;
    el.save.textContent = 'Menyimpan...';
    setFormError('');

    let uploadedPath = null;
    let databaseSaved = false;
    try {
      const sessionData = await backend.getSessionProfile();
      if (!sessionData.session || !sessionData.profile || !['admin', 'editor'].includes(sessionData.profile.role)) {
        throw new Error('Sesi pengurus dengan hak pengelolaan anggota tidak ditemukan. Silakan login kembali.');
      }

      if (file) uploadedPath = await uploadPhoto(file);

      const payload = {
        full_name: fullName,
        position,
        bio: el.bio.value.trim(),
        instagram_url: instagramUrl,
        photo_path: uploadedPath || state.editingPhotoPath,
        sort_order: sortOrder,
        is_active: true
      };

      let result;
      if (state.editingId) {
        result = await client.from('division_members')
          .update(payload)
          .eq('id', state.editingId)
          .select('id')
          .single();
      } else {
        payload.created_by = sessionData.session.user.id;
        result = await client.from('division_members')
          .insert(payload)
          .select('id')
          .single();
      }

      if (result.error) throw result.error;
      databaseSaved = true;

      let cleanupWarning = '';
      if (uploadedPath && state.editingPhotoPath) {
        const previousPath = state.editingPhotoPath;
        const cleanup = await client.storage.from(BUCKET).remove([previousPath]);
        if (cleanup.error) {
          cleanupWarning = ' Profil tersimpan, tetapi foto lama belum berhasil dibersihkan dari Storage.';
        } else {
          state.photoUrls.delete(previousPath);
        }
      }

      el.dialog.close();
      clearForm();
      await loadMembers();
      setFeedback(
        (wasEditing ? 'Profil anggota berhasil diperbarui.' : 'Profil anggota berhasil ditambahkan.') + cleanupWarning,
        cleanupWarning ? 'error' : 'success'
      );
    } catch (error) {
      if (uploadedPath && !databaseSaved) {
        const cleanup = await client.storage.from(BUCKET).remove([uploadedPath]);
        if (cleanup.error) {
          console.warn('Foto unggahan yang gagal disimpan belum dapat dibersihkan:', cleanup.error);
        }
      }

      console.error('Menyimpan profil anggota gagal:', error);
      if (databaseSaved) {
        el.dialog.close();
        clearForm();
        setFeedback('Profil sudah tersimpan, tetapi daftar gagal dimuat ulang. Muat ulang halaman untuk memperbarui tampilan. ' + error.message, 'error');
      } else {
        setFormError(error.message || 'Profil anggota gagal disimpan.');
      }
    } finally {
      state.busy = false;
      el.save.disabled = false;
      el.save.textContent = wasEditing ? 'Simpan Perubahan' : 'Simpan Anggota';
    }
  }

  async function deleteMember(member) {
    if (!state.canManage || !member || state.busy) return;
    const confirmed = window.confirm(
      'Hapus profil ' + member.full_name + '? Data profil dan foto anggota akan dihapus.'
    );
    if (!confirmed) return;

    state.busy = true;
    try {
      const { error: photoError } = await client.storage.from(BUCKET).remove([member.photo_path]);
      if (photoError) {
        throw new Error('Foto anggota belum berhasil dihapus dari Storage: ' + photoError.message);
      }

      const { error: rowError } = await client.from('division_members')
        .delete()
        .eq('id', member.id);
      if (rowError) {
        throw new Error('Foto sudah dihapus, tetapi metadata profil belum terhapus. Hubungi administrator: ' + rowError.message);
      }

      state.photoUrls.delete(member.photo_path);
      await loadMembers();
      setFeedback('Profil ' + member.full_name + ' berhasil dihapus.', 'success');
    } catch (error) {
      console.error('Menghapus profil anggota gagal:', error);
      setFeedback(error.message || 'Profil anggota gagal dihapus.', 'error');
    } finally {
      state.busy = false;
    }
  }

  function handleGridClick(event) {
    const button = event.target.closest('button[data-action]');
    if (!button || !state.canManage) return;
    const member = state.members.find(item => item.id === button.dataset.id);
    if (!member) return;

    if (button.dataset.action === 'edit') {
      openEditDialog(member);
    } else if (button.dataset.action === 'delete') {
      deleteMember(member);
    }
  }

  function handlePhotoChange() {
    releasePreviewObjectUrl();
    const file = el.photo.files?.[0];
    if (!file) {
      if (state.editingPhotoPath) {
        createPhotoUrl(state.editingPhotoPath)
          .then(url => showPhotoPreview(url))
          .catch(() => showPhotoPreview(null));
        el.photoCopy.textContent = 'Pilih foto baru hanya jika ingin mengganti foto saat ini.';
      } else {
        showPhotoPreview(null);
        el.photoCopy.textContent = 'Foto wajib dipilih ketika menambahkan anggota baru.';
      }
      return;
    }

    state.previewObjectUrl = URL.createObjectURL(file);
    showPhotoPreview(state.previewObjectUrl, 'Pratinjau foto yang dipilih');
    el.photoCopy.textContent = file.name + ' · ' + (file.size / 1024 / 1024).toFixed(2) + ' MiB';
  }

  function bindEvents() {
    el.add.addEventListener('click', openCreateDialog);
    el.search.addEventListener('input', renderMembers);
    el.grid.addEventListener('click', handleGridClick);
    el.form.addEventListener('submit', saveMember);
    el.photo.addEventListener('change', handlePhotoChange);
    el.close.addEventListener('click', () => el.dialog.close());
    el.cancel.addEventListener('click', () => el.dialog.close());
    el.dialog.addEventListener('click', event => {
      if (event.target === el.dialog) el.dialog.close();
    });
    el.dialog.addEventListener('close', () => {
      releasePreviewObjectUrl();
      el.save.disabled = false;
      state.busy = false;
    });
    document.querySelectorAll('[data-current-year]').forEach(node => {
      node.textContent = String(new Date().getFullYear());
    });
  }

  async function init() {
    if (!backend?.configured || !client) {
      setFeedback('Koneksi Supabase belum siap. Periksa konfigurasi kemudian muat ulang halaman.', 'error');
      el.count.textContent = 'Koneksi belum tersedia';
      return;
    }

    try {
      const sessionData = await backend.getSessionProfile();
      state.session = sessionData.session;
      state.profile = sessionData.profile;

      if (!state.session || !state.profile || !['admin', 'editor', 'treasurer'].includes(state.profile.role)) {
        window.location.replace('index.html');
        return;
      }

      state.canManage = ['admin', 'editor'].includes(state.profile.role);
      el.add.hidden = !state.canManage;
      if (!state.canManage) {
        el.add.remove();
      }

      bindEvents();
      await loadMembers();
    } catch (error) {
      console.error('Inisialisasi Anggota Divisi gagal:', error);
      setFeedback('Halaman Anggota Divisi belum dapat dimuat: ' + (error.message || 'Terjadi kesalahan.'), 'error');
      el.count.textContent = 'Data belum tersedia';
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
