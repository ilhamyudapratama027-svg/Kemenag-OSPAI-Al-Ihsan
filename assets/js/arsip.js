(() => {
  'use strict';

  const BUCKET = 'kemenag-arsip';
  const MAX_FILE_SIZE = 20 * 1024 * 1024;
  const ALLOWED_MIME = {
    pdf: 'application/pdf',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ppt: 'application/vnd.ms-powerpoint',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png'
  };
  const CATEGORY_LABELS = {
    administrasi: 'Administrasi',
    program_kerja: 'Program Kerja',
    laporan: 'Laporan',
    surat: 'Surat',
    lainnya: 'Lainnya'
  };
  const ALLOWED_ROLES = ['admin', 'editor', 'treasurer'];

  const $ = (id) => document.getElementById(id);
  const els = {
    feedback: $('archive-feedback'),
    add: $('archive-add-button'),
    login: $('archive-login-link'),
    logout: $('archive-logout-button'),
    total: $('archive-total-count'),
    publicCount: $('archive-public-count'),
    internalCount: $('archive-internal-count'),
    resultCount: $('archive-result-count'),
    search: $('archive-search'),
    categoryFilter: $('archive-category-filter'),
    visibilityFilter: $('archive-visibility-filter'),
    list: $('archive-document-list'),
    formDialog: $('archive-form-dialog'),
    form: $('archive-form'),
    formTitle: $('archive-form-title'),
    title: $('archive-title'),
    category: $('archive-category'),
    visibility: $('archive-visibility'),
    documentDate: $('archive-document-date'),
    description: $('archive-description'),
    fileField: $('archive-file-field'),
    file: $('archive-file'),
    formError: $('archive-form-error'),
    save: $('archive-save-button'),
    previewDialog: $('archive-preview-dialog'),
    previewTitle: $('archive-preview-title'),
    previewContent: $('archive-preview-content'),
    previewDownload: $('archive-preview-download')
  };

  const state = {
    client: null,
    session: null,
    profile: null,
    canManage: false,
    documents: [],
    editingId: null,
    currentPreviewUrl: null
  };

  function notify(message, type = 'info') {
    if (els.feedback) {
      els.feedback.textContent = message;
      els.feedback.classList.toggle('is-error', type === 'error');
      els.feedback.classList.toggle('is-success', type === 'success');
    }
    const toast = $('site-toast');
    if (toast) {
      toast.textContent = message;
      toast.classList.add('show');
      window.setTimeout(() => toast.classList.remove('show'), 3500);
    }
  }

  function makeElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined && text !== null) element.textContent = String(text);
    return element;
  }

  function formatDate(value) {
    if (!value) return 'Tanggal tidak dicantumkan';
    const date = new Date(`${value}T00:00:00`);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat('id-ID', { day: '2-digit', month: 'long', year: 'numeric' }).format(date);
  }

  function formatSize(bytes) {
    const size = Number(bytes) || 0;
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
    return `${(size / (1024 * 1024)).toFixed(1)} MiB`;
  }

  function fileExtension(fileName) {
    const match = String(fileName || '').toLowerCase().match(/\.([a-z0-9]+)$/);
    return match ? match[1] : '';
  }

  function fileLabel(extension) {
    return extension ? extension.toUpperCase() : 'FILE';
  }

  function signedInForArchive(profile) {
    return Boolean(profile && ALLOWED_ROLES.includes(profile.role));
  }

  async function initializeAccess() {
    const backend = window.KOSPAIBackend;
    if (!backend?.configured || !backend.client?.from || !backend.client?.storage) {
      throw new Error('Supabase belum siap. Periksa URL, publishable key, dan pemuatan supabase-client.js.');
    }
    state.client = backend.client;

    const { data, error } = await state.client.auth.getSession();
    if (error) throw error;
    state.session = data?.session || null;

    if (state.session && typeof backend.getSessionProfile === 'function') {
      try {
        const result = await backend.getSessionProfile();
        state.profile = result?.profile || null;
      } catch (profileError) {
        console.warn('Profil Arsip tidak dapat diperiksa:', profileError);
      }
    }

    state.canManage = Boolean(state.session && signedInForArchive(state.profile));
    if (els.add) els.add.hidden = !state.canManage;
    if (els.login) els.login.hidden = Boolean(state.session);
    if (els.logout) els.logout.hidden = !state.session;
    if (els.visibilityFilter && !state.canManage) {
      const internalOption = els.visibilityFilter.querySelector('option[value="internal"]');
      if (internalOption) internalOption.hidden = true;
    }
  }

  async function loadDocuments() {
    notify('Memuat daftar dokumen arsip...');
    const { data, error } = await state.client
      .from('archive_documents')
      .select('id,title,description,category,visibility,document_date,original_name,storage_path,mime_type,file_size,uploaded_by,created_at')
      .order('document_date', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false });
    if (error) throw error;
    state.documents = Array.isArray(data) ? data : [];
    renderDocuments();
    updateStats();
    notify(state.documents.length ? 'Daftar arsip berhasil dimuat.' : 'Belum ada dokumen yang dapat ditampilkan.', 'success');
  }

  function updateStats() {
    const publicTotal = state.documents.filter((item) => item.visibility === 'public').length;
    const internalTotal = state.documents.filter((item) => item.visibility === 'internal').length;
    els.total.textContent = String(state.documents.length);
    els.publicCount.textContent = String(publicTotal);
    els.internalCount.textContent = String(internalTotal);
  }

  function filteredDocuments() {
    const query = String(els.search?.value || '').trim().toLocaleLowerCase('id-ID');
    const category = els.categoryFilter?.value || 'all';
    const visibility = els.visibilityFilter?.value || 'all';
    return state.documents.filter((item) => {
      const matchesQuery = !query || [item.title, item.description, item.original_name, CATEGORY_LABELS[item.category]]
        .some((value) => String(value || '').toLocaleLowerCase('id-ID').includes(query));
      const matchesCategory = category === 'all' || item.category === category;
      const matchesVisibility = visibility === 'all' || item.visibility === visibility;
      return matchesQuery && matchesCategory && matchesVisibility;
    });
  }

  function renderDocuments() {
    const items = filteredDocuments();
    els.list.replaceChildren();
    els.resultCount.textContent = `${items.length} dokumen`;

    if (!items.length) {
      const empty = makeElement('div', 'archive-empty-state');
      empty.append(
        makeElement('span', 'archive-empty-icon', '▱'),
        makeElement('strong', '', state.documents.length ? 'Dokumen tidak ditemukan' : 'Belum ada dokumen'),
        makeElement('p', '', state.documents.length ? 'Ubah kata pencarian atau filter kategori.' : 'Dokumen yang diunggah akan ditampilkan di sini.')
      );
      els.list.append(empty);
      return;
    }

    const fragment = document.createDocumentFragment();
    items.forEach((item) => {
      const card = makeElement('article', 'archive-document-card');
      const extension = fileExtension(item.original_name);
      const icon = makeElement('span', 'archive-file-icon', fileLabel(extension));
      const main = makeElement('div', 'archive-document-main');
      const title = makeElement('h3', 'archive-document-title', item.title);
      const description = makeElement('p', 'archive-document-description', item.description || item.original_name || 'Tidak ada keterangan.');
      const meta = makeElement('div', 'archive-document-meta');
      const category = makeElement('span', 'archive-tag', CATEGORY_LABELS[item.category] || 'Lainnya');
      const visibility = makeElement('span', `archive-tag${item.visibility === 'internal' ? ' is-internal' : ''}`, item.visibility === 'internal' ? 'Internal' : 'Publik');
      meta.append(category, visibility, makeElement('span', '', formatDate(item.document_date)), makeElement('span', '', formatSize(item.file_size)));
      main.append(title, description, meta);

      const actions = makeElement('div', 'archive-document-actions');
      const preview = makeElement('button', '', 'Lihat');
      preview.type = 'button'; preview.dataset.action = 'preview'; preview.dataset.id = item.id;
      const download = makeElement('button', '', 'Unduh');
      download.type = 'button'; download.dataset.action = 'download'; download.dataset.id = item.id;
      actions.append(preview, download);
      if (state.canManage) {
        const edit = makeElement('button', '', 'Edit');
        edit.type = 'button'; edit.dataset.action = 'edit'; edit.dataset.id = item.id;
        const remove = makeElement('button', 'is-danger', 'Hapus');
        remove.type = 'button'; remove.dataset.action = 'delete'; remove.dataset.id = item.id;
        actions.append(edit, remove);
      }
      card.append(icon, main, actions);
      fragment.append(card);
    });
    els.list.append(fragment);
  }

  function showFormError(message) {
    els.formError.textContent = message;
    els.formError.hidden = !message;
  }

  function resetForm() {
    state.editingId = null;
    els.form.reset();
    els.formTitle.textContent = 'Unggah Dokumen';
    els.save.textContent = 'Simpan Dokumen';
    els.fileField.hidden = false;
    els.file.required = true;
    showFormError('');
  }

  function openCreateForm() {
    if (!state.canManage) return;
    resetForm();
    els.formDialog.showModal();
  }

  function openEditForm(documentRow) {
    if (!state.canManage || !documentRow) return;
    resetForm();
    state.editingId = documentRow.id;
    els.formTitle.textContent = 'Edit Informasi Dokumen';
    els.save.textContent = 'Simpan Perubahan';
    els.title.value = documentRow.title || '';
    els.category.value = documentRow.category || 'lainnya';
    els.visibility.value = documentRow.visibility || 'internal';
    els.documentDate.value = documentRow.document_date || '';
    els.description.value = documentRow.description || '';
    els.fileField.hidden = true;
    els.file.required = false;
    els.formDialog.showModal();
  }

  function validateFile(file) {
    if (!file) throw new Error('Pilih dokumen yang akan diunggah.');
    const extension = fileExtension(file.name);
    const mime = ALLOWED_MIME[extension];
    if (!mime) throw new Error('Format file tidak didukung. Gunakan PDF, Word, Excel, PowerPoint, JPG, atau PNG.');
    if (file.size <= 0 || file.size > MAX_FILE_SIZE) throw new Error('Ukuran file harus lebih dari 0 dan maksimal 20 MiB.');
    return { extension, mime };
  }

  function safeFileName(fileName) {
    return String(fileName || 'dokumen')
      .normalize('NFKC')
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 180) || 'dokumen';
  }

  async function saveDocument(event) {
    event.preventDefault();
    if (!state.canManage) {
      showFormError('Login pengurus bersama diperlukan untuk mengelola arsip.');
      return;
    }
    const title = els.title.value.trim();
    if (!title) { showFormError('Judul dokumen wajib diisi.'); return; }
    const payload = {
      title,
      description: els.description.value.trim(),
      category: els.category.value,
      visibility: els.visibility.value,
      document_date: els.documentDate.value || null
    };

    els.save.disabled = true;
    els.save.textContent = 'Menyimpan...';
    showFormError('');
    try {
      if (state.editingId) {
        const { error } = await state.client.from('archive_documents').update(payload).eq('id', state.editingId);
        if (error) throw error;
        els.formDialog.close();
        await loadDocuments();
        notify('Informasi dokumen berhasil diperbarui.', 'success');
        return;
      }

      const file = els.file.files?.[0];
      const { extension, mime } = validateFile(file);
      const { data: userData, error: userError } = await state.client.auth.getUser();
      if (userError) throw userError;
      const userId = userData?.user?.id;
      if (!userId) throw new Error('Sesi login tidak ditemukan. Silakan login kembali.');

      const year = payload.document_date ? payload.document_date.slice(0, 4) : String(new Date().getFullYear());
      const storagePath = `${payload.category}/${year}/${crypto.randomUUID()}.${extension}`;
      const upload = await state.client.storage.from(BUCKET).upload(storagePath, file, {
        cacheControl: '3600', upsert: false, contentType: mime
      });
      if (upload.error) throw upload.error;

      const insert = await state.client.from('archive_documents').insert({
        ...payload,
        original_name: safeFileName(file.name),
        storage_path: storagePath,
        mime_type: mime,
        file_size: file.size,
        uploaded_by: userId
      });
      if (insert.error) {
        const cleanup = await state.client.storage.from(BUCKET).remove([storagePath]);
        if (cleanup.error) {
          throw new Error(`Metadata gagal disimpan dan file Storage belum berhasil dibersihkan: ${insert.error.message}; ${cleanup.error.message}`);
        }
        throw insert.error;
      }

      els.formDialog.close();
      await loadDocuments();
      notify('Dokumen berhasil diunggah ke Arsip Organisasi.', 'success');
    } catch (error) {
      console.error('Menyimpan arsip gagal:', error);
      showFormError(error.message || 'Dokumen gagal disimpan.');
    } finally {
      els.save.disabled = false;
      els.save.textContent = state.editingId ? 'Simpan Perubahan' : 'Simpan Dokumen';
    }
  }

  async function createDocumentUrl(documentRow, download = false) {
    const options = download ? { download: documentRow.original_name || true } : {};
    const { data, error } = await state.client.storage.from(BUCKET)
      .createSignedUrl(documentRow.storage_path, 300, options);
    if (error) throw error;
    if (!data?.signedUrl) throw new Error('Tautan dokumen tidak berhasil dibuat.');
    return data.signedUrl;
  }

  async function downloadDocument(documentRow) {
    try {
      const url = await createDocumentUrl(documentRow, true);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.target = '_blank';
      anchor.rel = 'noopener';
      anchor.download = documentRow.original_name || '';
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
    } catch (error) {
      console.error(error);
      notify(`Dokumen gagal diunduh: ${error.message}`, 'error');
    }
  }

  async function previewDocument(documentRow) {
    try {
      const url = await createDocumentUrl(documentRow, false);
      state.currentPreviewUrl = url;
      els.previewTitle.textContent = documentRow.title;
      els.previewContent.replaceChildren();
      els.previewDownload.href = await createDocumentUrl(documentRow, true);
      const extension = fileExtension(documentRow.original_name);
      if (extension === 'pdf') {
        const frame = makeElement('iframe');
        frame.title = `Pratinjau ${documentRow.title}`;
        frame.src = url;
        els.previewContent.append(frame);
      } else if (['jpg', 'jpeg', 'png'].includes(extension)) {
        const image = makeElement('img');
        image.src = url;
        image.alt = documentRow.title;
        els.previewContent.append(image);
      } else {
        const message = makeElement('div', 'archive-preview-message');
        message.append(makeElement('strong', '', 'Pratinjau langsung tidak tersedia untuk format ini.'), makeElement('span', '', 'Gunakan tombol Unduh Dokumen untuk membuka file menggunakan aplikasi yang sesuai.'));
        els.previewContent.append(message);
      }
      els.previewDialog.showModal();
    } catch (error) {
      console.error(error);
      notify(`Dokumen gagal dibuka: ${error.message}`, 'error');
    }
  }

  async function deleteDocument(documentRow) {
    if (!state.canManage || !documentRow) return;
    const confirmed = window.confirm(`Hapus dokumen “${documentRow.title}” dari Arsip Organisasi? File dan metadata akan dihapus.`);
    if (!confirmed) return;
    try {
      const { error: storageError } = await state.client.storage.from(BUCKET).remove([documentRow.storage_path]);
      if (storageError) throw new Error(`File belum berhasil dihapus dari Storage: ${storageError.message}`);
      const { error: rowError } = await state.client.from('archive_documents').delete().eq('id', documentRow.id);
      if (rowError) throw new Error(`File Storage sudah dihapus, tetapi metadata belum terhapus. Hubungi administrator: ${rowError.message}`);
      await loadDocuments();
      notify('Dokumen berhasil dihapus.', 'success');
    } catch (error) {
      console.error(error);
      notify(error.message || 'Dokumen gagal dihapus.', 'error');
    }
  }

  function handleListClick(event) {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const documentRow = state.documents.find((item) => item.id === button.dataset.id);
    if (!documentRow) return;
    const action = button.dataset.action;
    if (action === 'preview') previewDocument(documentRow);
    if (action === 'download') downloadDocument(documentRow);
    if (action === 'edit') openEditForm(documentRow);
    if (action === 'delete') deleteDocument(documentRow);
  }

  function bindEvents() {
    els.add?.addEventListener('click', openCreateForm);
    els.form?.addEventListener('submit', saveDocument);
    els.list?.addEventListener('click', handleListClick);
    els.search?.addEventListener('input', renderDocuments);
    els.categoryFilter?.addEventListener('change', renderDocuments);
    els.visibilityFilter?.addEventListener('change', renderDocuments);
    document.querySelectorAll('[data-close-form]').forEach((button) => button.addEventListener('click', () => els.formDialog.close()));
    document.querySelectorAll('[data-close-preview]').forEach((button) => button.addEventListener('click', () => els.previewDialog.close()));
    els.formDialog?.addEventListener('click', (event) => { if (event.target === els.formDialog) els.formDialog.close(); });
    els.previewDialog?.addEventListener('click', (event) => { if (event.target === els.previewDialog) els.previewDialog.close(); });
    document.querySelector('[data-current-year]')?.replaceChildren(String(new Date().getFullYear()));
  }

  async function start() {
    bindEvents();
    try {
      await initializeAccess();
      await loadDocuments();
    } catch (error) {
      console.error('Modul Arsip gagal dimuat:', error);
      notify(`Arsip belum dapat dimuat: ${error.message}`, 'error');
      els.list.replaceChildren();
      const empty = makeElement('div', 'archive-empty-state');
      empty.append(makeElement('strong', '', 'Penyimpanan belum siap'), makeElement('p', '', error.message || 'Periksa konfigurasi Supabase dan migration Arsip.'));
      els.list.append(empty);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
