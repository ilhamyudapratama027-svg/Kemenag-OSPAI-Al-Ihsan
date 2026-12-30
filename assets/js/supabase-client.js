(() => {
  'use strict';
  const cfg = window.KEMENAG_SUPABASE_CONFIG || {};
  const sdk = window.supabase;
  const settingsPresent = Boolean(cfg.url && cfg.publishableKey);
  const configured = Boolean(settingsPresent && sdk?.createClient);
  const client = configured ? sdk.createClient(cfg.url, cfg.publishableKey, {
    auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true, flowType: 'pkce' }
  }) : null;

  const requireClient = () => {
    if (!settingsPresent) throw new Error('Konfigurasi Supabase belum lengkap. Periksa assets/js/supabase-config.js.');
    if (!client) throw new Error('Supabase JS SDK tidak termuat. Periksa koneksi internet/CDN.');
    return client;
  };

  async function getSessionProfile() {
    if (!configured) return { session: null, profile: null };
    const c = requireClient();
    const { data: sessionData, error: sessionError } = await c.auth.getSession();
    if (sessionError) throw sessionError;
    const session = sessionData.session;
    if (!session?.user) return { session: null, profile: null };
    const { data: profile, error } = await c.from('profiles')
      .select('user_id, username, display_name, role')
      .eq('user_id', session.user.id).maybeSingle();
    if (error) throw error;
    return { session, profile: profile || null };
  }

  async function signIn(username, password) {
    const c = requireClient();
    const submitted = String(username || '').trim();
    const clean = submitted.toLowerCase();
    const mappedEmail = cfg.loginAliases?.[clean];
    // Terima username alias (kemenag.id) atau alamat email Auth secara langsung.
    const email = mappedEmail || (clean.includes('@') ? submitted : '');
    if (!email) {
      throw new Error('Username belum dipetakan ke email admin. Pastikan loginAliases["kemenag.id"] di supabase-config.js sudah berisi email akun Auth.');
    }

    const { data, error } = await c.auth.signInWithPassword({ email, password });
    if (error) throw error;
    const { data: profile, error: profileError } = await c.from('profiles')
      .select('user_id, username, display_name, role')
      .eq('user_id', data.user.id).maybeSingle();
    if (profileError) { await c.auth.signOut(); throw profileError; }

    // Jika login memakai alias, username profil harus cocok. Jika memakai email,
    // profil tetap divalidasi berdasarkan UUID akun Auth dan role yang diizinkan.
    const validRole = profile && ['admin', 'editor', 'treasurer'].includes(profile.role);
    const validAlias = clean.includes('@') || (profile && profile.username.toLowerCase() === clean);
    if (!profile || !validRole || !validAlias) {
      await c.auth.signOut();
      throw new Error('Akun Auth berhasil diverifikasi, tetapi profil atau role belum terdaftar dengan benar di public.profiles. Jalankan SQL setup/create_admin_profile.sql setelah akun Auth dibuat.');
    }
    return { user: data.user, profile };
  }

  function onAuthStateChange(callback) {
    if (typeof callback !== 'function') throw new Error('Callback autentikasi tidak valid.');
    return requireClient().auth.onAuthStateChange(callback);
  }

  async function requestPasswordReset(email, redirectTo) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail) throw new Error('Email akun wajib diisi.');
    let destination;
    try {
      destination = new URL(redirectTo, window.location.href);
    } catch {
      throw new Error('Alamat tujuan pemulihan tidak valid.');
    }
    const expectedPath = new URL('reset-password.html', window.location.href).pathname;
    if (destination.origin !== window.location.origin || destination.pathname !== expectedPath) {
      throw new Error('Alamat tujuan pemulihan harus halaman reset-password pada website yang sama.');
    }
    const { error } = await requireClient().auth.resetPasswordForEmail(cleanEmail, {
      redirectTo: destination.href
    });
    if (error) throw error;
  }

  async function updateOwnPassword(newPassword) {
    const password = String(newPassword || '');
    if (password.length < 12) throw new Error('Password baru harus memiliki minimal 12 karakter.');
    const c = requireClient();
    const { data: sessionData, error: sessionError } = await c.auth.getSession();
    if (sessionError) throw sessionError;
    if (!sessionData.session?.user?.id) {
      throw new Error('Sesi pemulihan tidak tersedia atau sudah kedaluwarsa.');
    }
    const { data, error } = await c.auth.updateUser({ password });
    if (error) throw error;
    return data.user;
  }

  async function signOut() {
    const { error } = await requireClient().auth.signOut();
    if (error) throw error;
  }

  async function loadProfile() {
    const { profile } = await getSessionProfile();
    return profile;
  }

  async function loadEvents() {
    const { data, error } = await requireClient()
      .from('events')
      .select('id,title,category,description,start_date,end_date,dates,event_time,location,responsible,is_published,created_at')
      .order('start_date', { ascending: true });

    if (error) throw error;

    return (data || []).map(row => {

      // Agenda bawaan yang dilindungi.
      const fixed = [
        'haul',
        'nisfu-syaban',
        'milad-isra-miraj',
        'berlian',
        'ziarah-kubro',
        'istighosah'
      ].includes(row.id);

// Seluruh agenda dapat diedit oleh Admin dan Editor.
const editable = true;

// Agenda bawaan tetap dilindungi dari penghapusan.
const deletable = !fixed;

      return {
        id: row.id,
        title: row.title,
        category: row.category || 'Kegiatan',
        description: row.description || '',
        startDate: row.start_date,
        endDate: row.end_date || row.start_date,
        dates: Array.isArray(row.dates) && row.dates.length
          ? row.dates
          : undefined,
        time: row.event_time || '',
        location: row.location || '',
        responsible: row.responsible || '',
        isPublished: row.is_published,

        fixed,
        editable,
        deletable
      };
    });
  }

  async function insertEvent(event) {
    const payload = {
      id: event.id, title: event.title, category: event.category || 'Kegiatan', description: event.description || '',
      start_date: event.startDate, end_date: event.endDate || event.startDate, dates: event.dates || [],
      event_time: event.time || null, location: event.location || null, responsible: event.responsible || null,
      is_published: true
    };
    const { data, error } = await requireClient().from('events').insert(payload).select().single();
    if (error) throw error;
    return data;
  }

// Memperbarui agenda yang sudah tersimpan.
async function updateEvent(event) {
  const id = String(event?.id || '').trim();
  const title = String(event?.title || '').trim();
  const startDate = String(event?.startDate || '').trim();
  const endDate = String(event?.endDate || startDate).trim();

  if (!id) throw new Error('ID agenda tidak valid.');
  if (!title) throw new Error('Nama kegiatan wajib diisi.');
  if (!startDate || !endDate || endDate < startDate) {
    throw new Error('Tanggal agenda tidak valid.');
  }

  const payload = {
    title,
    category: event.category || 'Kegiatan',
    description: event.description || '',
    start_date: startDate,
    end_date: endDate,
    dates: Array.isArray(event.dates) ? event.dates : [],
    event_time: event.time || null,
    location: event.location || null,
    responsible: event.responsible || null,
    is_published: event.isPublished === undefined
      ? true
      : Boolean(event.isPublished)
  };

  const { data, error } = await requireClient()
    .from('events')
    .update(payload)
    .eq('id', id)
    .select()
    .single();

  if (error) throw error;
  return data;
}

  async function deleteEvent(id) {
    const eventId = String(id ?? '').trim();

    if (!eventId) {
      throw new Error('ID agenda tidak valid.');
    }

    // Agenda bawaan tidak boleh dihapus.
    const protectedEventIds = new Set([
      'haul',
      'nisfu-syaban',
      'milad-isra-miraj',
      'berlian',
      'ziarah-kubro',
      'istighosah'
    ]);

    if (protectedEventIds.has(eventId.toLowerCase())) {
      throw new Error('Agenda bawaan tidak dapat dihapus.');
    }

    const { data, error } = await requireClient()
      .from('events')
      .delete()
      .eq('id', eventId)
      .select('id')
      .maybeSingle();

    if (error) throw error;

    if (!data) {
      throw new Error('Agenda tidak dapat dihapus atau tidak ditemukan.');
    }
  }

  async function loadTarawihSchedules() {
    const { data, error } = await requireClient().from('tarawih_schedules')
      .select('service_date,imam_name,notes').gte('service_date','2027-02-10').lte('service_date','2027-03-03')
      .order('service_date', { ascending: true });
    if (error) throw error;
    return Object.fromEntries((data || []).map(row => [row.service_date, row.imam_name || '']));
  }

  async function saveTarawihSchedules(values) {
    const { data: userData, error: userError } = await requireClient().auth.getUser();
    if (userError) throw userError;
    const rows = Object.entries(values).map(([date, imam]) => ({
      service_date: date, imam_name: String(imam || '').trim() || null, updated_by: userData.user?.id || null
    }));
    if (!rows.length) return;
    const { error } = await requireClient().from('tarawih_schedules').upsert(rows, { onConflict: 'service_date' });
    if (error) throw error;
  }

  // Modul Notulensi Rapat. Metadata disimpan di tabel privat, lampiran di bucket Storage privat.
  async function loadMeetingMinutes() {
    const { data, error } = await requireClient().from('meeting_minutes')
      .select('id,title,meeting_date,meeting_time,location,chairperson,secretary,attendees,agenda,discussion,decisions,follow_up,status,attachment_path,attachment_name,attachment_mime,attachment_size,created_by,created_at,updated_at')
      .order('meeting_date', { ascending: false })
      .order('created_at', { ascending: false });
    if (error) throw error;
    return data || [];
  }

  async function insertMeetingMinute(record) {
    const { data, error } = await requireClient().from('meeting_minutes')
      .insert(record).select().single();
    if (error) throw error;
    return data;
  }

  async function updateMeetingMinute(id, record) {
    const c = requireClient();
    const { data: userData, error: userError } = await c.auth.getUser();
    if (userError) throw userError;
    const { data, error } = await c.from('meeting_minutes')
      .update({ ...record, updated_by: userData.user?.id || null })
      .eq('id', id).select().single();
    if (error) throw error;
    return data;
  }

  async function setMeetingMinuteStatus(id, status) {
    if (!['active', 'archived'].includes(status)) throw new Error('Status arsip tidak valid.');
    return updateMeetingMinute(id, { status });
  }

  async function deleteMeetingMinute(id) {
    const { data, error } = await requireClient().from('meeting_minutes')
      .delete().eq('id', id).select('id').single();
    if (error) throw error;
    return data;
  }

  async function uploadMeetingMinuteFile(recordId, file, contentType) {
    const c = requireClient();
    const { data: userData, error: userError } = await c.auth.getUser();
    if (userError) throw userError;
    if (!userData.user?.id) throw new Error('Sesi login tidak ditemukan. Silakan login kembali.');
    const safeName = String(file?.name || 'lampiran').normalize('NFKC')
      .replace(/[\\/]/g, '-')
      .replace(/[^\p{L}\p{N}._-]+/gu, '-')
      .replace(/-+/g, '-')
      .replace(/^[-.]+|[-.]+$/g, '')
      .slice(0, 100) || 'lampiran';
    const path = `${userData.user.id}/${recordId}/${Date.now()}-${safeName}`;
    const { error } = await c.storage.from('meeting-minutes').upload(path, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: contentType || file.type || 'application/octet-stream'
    });
    if (error) throw error;
    return path;
  }

  async function removeMeetingMinuteFile(path) {
    if (!path) return;
    const { error } = await requireClient().storage.from('meeting-minutes').remove([path]);
    if (error) throw error;
  }

  async function createMeetingMinuteFileUrl(path) {
    if (!path) throw new Error('Lampiran tidak tersedia.');
    const { data, error } = await requireClient().storage.from('meeting-minutes').createSignedUrl(path, 300);
    if (error) throw error;
    if (!data?.signedUrl) throw new Error('Tautan unduhan sementara tidak berhasil dibuat.');
    return data.signedUrl;
  }

  // Modul Buku Kas V1.6. Seluruh query tunduk pada RLS migration 004.
  async function loadCashTransactions() {
    const c = requireClient();
    const rows = [];
    const pageSize = 1000;
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await c.from('cash_transactions')
        .select('id,transaction_date,transaction_type,category,counterparty,description,amount,status,void_reason,voided_by,voided_at,receipt_path,receipt_name,receipt_mime,receipt_size,created_by,updated_by,created_at,updated_at')
        .order('transaction_date', { ascending: false })
        .order('created_at', { ascending: false })
        .range(offset, offset + pageSize - 1);
      if (error) throw error;
      rows.push(...(data || []));
      if (!data || data.length < pageSize) break;
    }
    return rows;
  }

  async function insertCashTransaction(record) {
    const c = requireClient();
    const { data: userData, error: userError } = await c.auth.getUser();
    if (userError) throw userError;
    if (!userData.user?.id) throw new Error('Sesi login tidak ditemukan. Silakan login kembali.');
    const payload = {
      id: record.id,
      transaction_date: record.transaction_date,
      transaction_type: record.transaction_type,
      category: record.category,
      counterparty: record.counterparty || null,
      description: record.description || '',
      amount: record.amount,
      created_by: userData.user.id,
      status: 'posted',
      receipt_path: record.receipt_path || null,
      receipt_name: record.receipt_name || null,
      receipt_mime: record.receipt_mime || null,
      receipt_size: record.receipt_size || null
    };
    const { data, error } = await c.from('cash_transactions').insert(payload).select().single();
    if (error) throw error;
    return data;
  }

  async function updateCashTransaction(id, record) {
    const payload = {
      transaction_date: record.transaction_date,
      transaction_type: record.transaction_type,
      category: record.category,
      counterparty: record.counterparty || null,
      description: record.description || '',
      amount: record.amount
    };
    const { data, error } = await requireClient().from('cash_transactions')
      .update(payload).eq('id', id).eq('status', 'posted').select().single();
    if (error) throw error;
    return data;
  }

  async function voidCashTransaction(id, reason) {
    const cleanReason = String(reason || '').trim();
    if (cleanReason.length < 8) throw new Error('Alasan pembatalan minimal 8 karakter.');
    const { data, error } = await requireClient().from('cash_transactions')
      .update({ status: 'voided', void_reason: cleanReason })
      .eq('id', id).eq('status', 'posted').select().single();
    if (error) throw error;
    return data;
  }

  async function uploadCashReceipt(transactionId, file, contentType) {
    const c = requireClient();
    const { data: userData, error: userError } = await c.auth.getUser();
    if (userError) throw userError;
    if (!userData.user?.id) throw new Error('Sesi login tidak ditemukan. Silakan login kembali.');
    const safeName = String(file?.name || 'bukti-transaksi').normalize('NFKC')
      .replace(/[\\/]/g, '-')
      .replace(/[^\p{L}\p{N}._-]+/gu, '-')
      .replace(/-+/g, '-')
      .replace(/^[-.]+|[-.]+$/g, '')
      .slice(0, 100) || 'bukti-transaksi';
    const path = `${userData.user.id}/${transactionId}/${Date.now()}-${safeName}`;
    const { error } = await c.storage.from('cash-transaction-receipts').upload(path, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: contentType || file.type || 'application/octet-stream'
    });
    if (error) throw error;
    return path;
  }

  async function attachCashReceipt(transactionId, file, path, contentType) {
    const { data, error } = await requireClient().from('cash_transactions')
      .update({
        receipt_path: path,
        receipt_name: file.name,
        receipt_mime: contentType || file.type,
        receipt_size: file.size
      })
      .eq('id', transactionId).eq('status', 'posted')
      .is('receipt_path', null).select().single();
    if (error) throw error;
    return data;
  }

  async function removeCashReceipt(path) {
    if (!path) return;
    const { error } = await requireClient().storage.from('cash-transaction-receipts').remove([path]);
    if (error) throw error;
  }

  async function createCashReceiptSignedUrl(path) {
    if (!path) throw new Error('Bukti transaksi tidak tersedia.');
    const { data, error } = await requireClient().storage.from('cash-transaction-receipts').createSignedUrl(path, 300);
    if (error) throw error;
    if (!data?.signedUrl) throw new Error('Tautan bukti transaksi tidak berhasil dibuat.');
    return data.signedUrl;
  }

  async function loadCashTransactionAudit(transactionId) {
    const { data, error } = await requireClient().from('cash_transaction_audit')
      .select('id,transaction_id,action,actor_user_id,before_data,after_data,created_at')
      .eq('transaction_id', transactionId)
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) throw error;
    return data || [];
  }

  async function migrateLegacyLocalData() {
    const c = requireClient();
    const safeRead = key => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } };
    const oldEvents = safeRead('kemenagOspaiEventsV11');
    const oldImams = safeRead('kemenagOspaiBerlianImamsV11');
    let eventsCount = 0, slotsCount = 0;
    if (Array.isArray(oldEvents) && oldEvents.length) {
      const rows = oldEvents.filter(x => x && x.id && x.startDate).map(x => ({
        id: String(x.id), title: String(x.title || 'Agenda tanpa judul'), category: x.category || 'Kegiatan',
        description: x.description || '', start_date: x.startDate, end_date: x.endDate || x.startDate,
        dates: Array.isArray(x.dates) ? x.dates : [], event_time: x.time || null,
        location: x.location || null, responsible: x.responsible || null, is_published: true
      }));
      if (rows.length) {
        const { error } = await c.from('events').upsert(rows, { onConflict: 'id' });
        if (error) throw error;
        eventsCount = rows.length;
      }
    }
    if (oldImams && typeof oldImams === 'object' && !Array.isArray(oldImams)) {
      const rows = Object.entries(oldImams).filter(([d]) => d >= '2027-02-10' && d <= '2027-03-03')
        .map(([d, name]) => ({ service_date: d, imam_name: String(name || '').trim() || null }));
      if (rows.length) {
        const { error } = await c.from('tarawih_schedules').upsert(rows, { onConflict: 'service_date' });
        if (error) throw error;
        slotsCount = rows.length;
      }
    }
    return { eventsCount, slotsCount };
  }


  // Modul Dokumentasi Acara V1.7 — album dan media pada bucket privat terpisah.
  const DOCUMENTATION_BUCKET = 'event-documentation';
  const DOCUMENTATION_IMAGE_LIMIT = 15000000;
  const DOCUMENTATION_VIDEO_LIMIT = 48000000;
  const DOCUMENTATION_TUS_THRESHOLD = 6 * 1024 * 1024;
  const documentationSignedUrlCache = new Map();

  const DOCUMENTATION_MIME_EXTENSIONS = Object.freeze({
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'video/quicktime': 'mov'
  });

  function assertDocumentationId(value, label = 'ID') {
    const id = String(value || '').trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
      throw new Error(`${label} tidak valid.`);
    }
    return id;
  }

  function validateDocumentationAlbum(record) {
    const title = String(record?.title || '').trim();
    const category = String(record?.category || 'Kegiatan').trim();
    const eventDate = String(record?.event_date || '').trim();
    const location = String(record?.location || '').trim();
    const description = String(record?.description || '').trim();
    if (title.length < 3 || title.length > 160) throw new Error('Judul album harus berisi 3–160 karakter.');
    if (category.length < 1 || category.length > 80) throw new Error('Kategori harus berisi 1–80 karakter.');
    const dateParts = /^\d{4}-\d{2}-\d{2}$/.test(eventDate) ? eventDate.split('-').map(Number) : null;
    const parsedDate = dateParts ? new Date(Date.UTC(dateParts[0], dateParts[1] - 1, dateParts[2])) : null;
    if (!parsedDate || Number.isNaN(parsedDate.getTime()) || parsedDate.getUTCFullYear() !== dateParts[0] || parsedDate.getUTCMonth() + 1 !== dateParts[1] || parsedDate.getUTCDate() !== dateParts[2]) {
      throw new Error('Tanggal kegiatan wajib diisi dengan format yang benar.');
    }
    if (location.length > 200) throw new Error('Lokasi maksimal 200 karakter.');
    if (description.length > 3000) throw new Error('Deskripsi maksimal 3.000 karakter.');
    return {
      title, category, event_date: eventDate,
      location: location || null,
      description,
      event_id: record?.event_id ? String(record.event_id).trim() : null
    };
  }

  async function loadDocumentationAlbums(options = {}) {
    const c = requireClient();
    let query = c.from('event_documentation_albums')
      .select('id,event_id,title,category,event_date,location,description,status,created_by,created_at,updated_at')
      .order('event_date', { ascending: false })
      .order('created_at', { ascending: false });
    if (options.includeArchived === false) query = query.eq('status', 'active');
    const { data: albums, error } = await query;
    if (error) throw error;
    const rows = albums || [];
    if (!rows.length) return [];

    const ids = rows.map(row => row.id);
    const { data: media, error: mediaError } = await c.from('event_documentation_media')
      .select('id,album_id,media_type,storage_path,original_name,mime_type,file_size,caption,is_cover,sort_order,created_by,created_at')
      .in('album_id', ids)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true });
    if (mediaError) throw mediaError;

    const grouped = new Map(ids.map(id => [id, []]));
    (media || []).forEach(item => grouped.get(item.album_id)?.push(item));
    return rows.map(album => {
      const albumMedia = grouped.get(album.id) || [];
      return {
        ...album,
        media: albumMedia,
        media_count: albumMedia.length,
        image_count: albumMedia.filter(item => item.media_type === 'image').length,
        video_count: albumMedia.filter(item => item.media_type === 'video').length,
        cover: albumMedia.find(item => item.is_cover) || albumMedia.find(item => item.media_type === 'image') || null
      };
    });
  }

  async function loadDocumentationMedia(albumId) {
    const id = assertDocumentationId(albumId, 'Album');
    const { data, error } = await requireClient().from('event_documentation_media')
      .select('id,album_id,media_type,storage_path,original_name,mime_type,file_size,caption,is_cover,sort_order,created_by,created_at')
      .eq('album_id', id)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true });
    if (error) throw error;
    return data || [];
  }

  async function createDocumentationAlbum(record) {
    const payload = validateDocumentationAlbum(record);
    const { data, error } = await requireClient().from('event_documentation_albums')
      .insert(payload).select().single();
    if (error) throw error;
    return data;
  }

  async function updateDocumentationAlbum(albumId, record) {
    const id = assertDocumentationId(albumId, 'Album');
    const payload = validateDocumentationAlbum(record);
    const { data, error } = await requireClient().from('event_documentation_albums')
      .update(payload).eq('id', id).select().single();
    if (error) throw error;
    return data;
  }

  async function setDocumentationAlbumStatus(albumId, status) {
    const id = assertDocumentationId(albumId, 'Album');
    if (!['active', 'archived'].includes(status)) throw new Error('Status album tidak valid.');
    const { data, error } = await requireClient().from('event_documentation_albums')
      .update({ status }).eq('id', id).select().single();
    if (error) throw error;
    return data;
  }

  async function createDocumentationMediaUrl(storagePath) {
    const path = String(storagePath || '').trim();
    if (!path) throw new Error('Lokasi media tidak tersedia.');
    const cached = documentationSignedUrlCache.get(path);
    if (cached && cached.expiresAt > Date.now()) return cached.url;
    const { data, error } = await requireClient().storage.from(DOCUMENTATION_BUCKET)
      .createSignedUrl(path, 300);
    if (error) throw error;
    if (!data?.signedUrl) throw new Error('Tautan media sementara gagal dibuat.');
    documentationSignedUrlCache.set(path, { url: data.signedUrl, expiresAt: Date.now() + 240000 });
    return data.signedUrl;
  }

  function validateDocumentationFile(file) {
    if (!(file instanceof File)) throw new Error('Berkas dokumentasi tidak valid.');
    const mime = String(file.type || '').toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(DOCUMENTATION_MIME_EXTENSIONS, mime)) {
      throw new Error('Format tidak didukung. Gunakan JPG, PNG, WEBP, MP4, WEBM, atau MOV.');
    }
    const image = mime.startsWith('image/');
    const limit = image ? DOCUMENTATION_IMAGE_LIMIT : DOCUMENTATION_VIDEO_LIMIT;
    if (!Number.isFinite(file.size) || file.size < 1 || file.size > limit) {
      const max = image ? '15 MB' : '48 MB';
      throw new Error(`Ukuran ${image ? 'foto' : 'video'} maksimal ${max}: ${file.name || 'berkas'}.`);
    }
    return { mime, mediaType: image ? 'image' : 'video', extension: DOCUMENTATION_MIME_EXTENSIONS[mime] };
  }

  async function uploadDocumentationObjectStandardWithProgress(c, file, initialPath, mime, onProgress) {
    const cfg = window.KEMENAG_SUPABASE_CONFIG || {};
    const projectUrl = String(cfg.url || '').replace(/\/+$/, '');
    if (!projectUrl || !cfg.publishableKey) {
      throw new Error('URL atau publishable key Supabase belum tersedia untuk upload foto.');
    }

    const { data: sessionData, error: sessionError } = await c.auth.getSession();
    if (sessionError) throw sessionError;
    const accessToken = sessionData?.session?.access_token;
    if (!accessToken) throw new Error('Sesi login tidak tersedia. Silakan login kembali.');

    // Supabase Storage standard upload memakai endpoint object yang sama dengan SDK,
    // tetapi XMLHttpRequest menyediakan progress byte untuk berkas kecil.
    const encodedPath = initialPath.split('/').map(encodeURIComponent).join('/');
    const endpoint = `${projectUrl}/storage/v1/object/${encodeURIComponent(DOCUMENTATION_BUCKET)}/${encodedPath}`;

    await new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', endpoint, true);
      xhr.timeout = 180000;
      xhr.setRequestHeader('authorization', `Bearer ${accessToken}`);
      xhr.setRequestHeader('apikey', cfg.publishableKey);
      xhr.setRequestHeader('content-type', mime);
      xhr.setRequestHeader('cache-control', '3600');
      xhr.setRequestHeader('x-upsert', 'false');

      xhr.upload.addEventListener('progress', event => {
        if (event.lengthComputable && typeof onProgress === 'function') {
          onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
        }
      });

      xhr.addEventListener('load', () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          if (typeof onProgress === 'function') onProgress(100);
          resolve();
          return;
        }
        let detail = `Storage menolak unggahan (HTTP ${xhr.status}).`;
        try {
          const body = JSON.parse(xhr.responseText || '{}');
          detail = body.message || body.error || body.error_description || detail;
        } catch { /* gunakan pesan HTTP jika respons bukan JSON */ }
        reject(new Error(detail));
      });
      xhr.addEventListener('error', () => reject(new Error('Koneksi terputus saat mengunggah. Periksa jaringan lalu coba kembali.')));
      xhr.addEventListener('timeout', () => reject(new Error('Unggahan melewati batas waktu 3 menit. Coba jaringan yang lebih stabil atau perkecil foto.')));
      xhr.addEventListener('abort', () => reject(new Error('Unggahan dibatalkan.')));
      xhr.send(file);
    });
    return initialPath;
  }

  async function uploadDocumentationObject(c, file, initialPath, mime, onProgress) {
    if (file.size <= DOCUMENTATION_TUS_THRESHOLD) {
      return uploadDocumentationObjectStandardWithProgress(c, file, initialPath, mime, onProgress);
    }

    if (!window.tus?.Upload) {
      throw new Error('Komponen upload resumable belum termuat. Muat ulang halaman dan coba kembali.');
    }
    const cfg = window.KEMENAG_SUPABASE_CONFIG || {};
    const projectUrl = String(cfg.url || '').replace(/\/+$/, '');
    if (!projectUrl || !cfg.publishableKey) throw new Error('URL atau publishable key Supabase belum tersedia untuk upload video.');
    const projectHost = new URL(projectUrl).hostname;
    const projectRef = projectHost.endsWith('.supabase.co') ? projectHost.slice(0, -'.supabase.co'.length) : '';
    const tusEndpoint = projectRef
      ? `https://${projectRef}.storage.supabase.co/storage/v1/upload/resumable`
      : `${projectUrl}/storage/v1/upload/resumable`;
    const { data: sessionData, error: sessionError } = await c.auth.getSession();
    if (sessionError) throw sessionError;
    const accessToken = sessionData?.session?.access_token;
    if (!accessToken) throw new Error('Sesi login tidak tersedia. Silakan login kembali.');

    let objectPath = initialPath;
    await new Promise((resolve, reject) => {
      const upload = new window.tus.Upload(file, {
        endpoint: tusEndpoint,
        headers: { authorization: `Bearer ${accessToken}`, apikey: cfg.publishableKey, 'x-upsert': 'false' },
        uploadDataDuringCreation: true,
        metadata: {
          bucketName: DOCUMENTATION_BUCKET,
          objectName: initialPath,
          contentType: mime,
          cacheControl: '3600'
        },
        chunkSize: 6 * 1024 * 1024,
        retryDelays: [0, 3000, 5000, 10000, 20000],
        removeFingerprintOnSuccess: true,
        onError: reject,
        onProgress: (uploaded, total) => {
          if (typeof onProgress === 'function') onProgress(total ? Math.round((uploaded / total) * 100) : 0);
        },
        onSuccess: resolve
      });

      upload.findPreviousUploads().then(previous => {
        const resumable = (previous || []).find(item =>
          item?.metadata?.bucketName === DOCUMENTATION_BUCKET &&
          String(item?.metadata?.objectName || '').startsWith(`${initialPath.split('/')[0]}/${initialPath.split('/')[1]}/`)
        );
        if (resumable) {
          objectPath = resumable.metadata.objectName;
          upload.resumeFromPreviousUpload(resumable);
        }
        upload.start();
      }).catch(reject);
    });
    return objectPath;
  }

  async function uploadDocumentationMedia(albumId, file, options = {}) {
    const id = assertDocumentationId(albumId, 'Album');
    const { mime, mediaType, extension } = validateDocumentationFile(file);
    const c = requireClient();
    const { data: userData, error: userError } = await c.auth.getUser();
    if (userError) throw userError;
    const userId = userData?.user?.id;
    if (!userId) throw new Error('Sesi login tidak ditemukan. Silakan login kembali.');

    const albumResult = await c.from('event_documentation_albums')
      .select('id,status').eq('id', id).single();
    if (albumResult.error) throw albumResult.error;
    if (albumResult.data.status !== 'active') throw new Error('Album sudah diarsipkan dan tidak menerima unggahan baru.');

    const objectName = `${crypto.randomUUID()}.${extension}`;
    const initialPath = `${userId}/${id}/${objectName}`;
    if (typeof options.onStage === 'function') options.onStage('uploading');
    const storagePath = await uploadDocumentationObject(c, file, initialPath, mime, options.onProgress);
    if (typeof options.onStage === 'function') options.onStage('saving');
    const originalName = String(file.name || `dokumentasi.${extension}`).normalize('NFKC').slice(0, 255);
    const caption = String(options.caption || '').trim().slice(0, 1000);
    const insert = await c.from('event_documentation_media').insert({
      album_id: id,
      media_type: mediaType,
      storage_path: storagePath,
      original_name: originalName,
      mime_type: mime,
      file_size: file.size,
      caption,
      is_cover: false,
      sort_order: Number.isInteger(options.sortOrder) ? Math.max(0, Math.min(100000, options.sortOrder)) : 0
    }).select().single();

    if (insert.error) {
      const rollback = await c.storage.from(DOCUMENTATION_BUCKET).remove([storagePath]);
      if (rollback.error) {
        throw new Error(`Metadata gagal disimpan dan file belum berhasil dibersihkan dari Storage: ${insert.error.message}; ${rollback.error.message}`);
      }
      throw insert.error;
    }
    if (typeof options.onStage === 'function') options.onStage('complete');
    return insert.data;
  }

  async function updateDocumentationMedia(mediaId, changes = {}) {
    const id = assertDocumentationId(mediaId, 'Media');
    const payload = {};
    if (Object.prototype.hasOwnProperty.call(changes, 'caption')) {
      payload.caption = String(changes.caption || '').trim().slice(0, 1000);
    }
    if (Object.prototype.hasOwnProperty.call(changes, 'sort_order')) {
      const order = Number(changes.sort_order);
      if (!Number.isInteger(order) || order < 0 || order > 100000) throw new Error('Urutan media tidak valid.');
      payload.sort_order = order;
    }
    if (Object.prototype.hasOwnProperty.call(changes, 'is_cover')) {
      const { data: current, error: currentError } = await requireClient().from('event_documentation_media')
        .select('id,album_id,media_type').eq('id', id).single();
      if (currentError) throw currentError;
      if (changes.is_cover && current.media_type !== 'image') throw new Error('Sampul album harus berupa foto.');
      if (changes.is_cover) {
        const { error: clearError } = await requireClient().from('event_documentation_media')
          .update({ is_cover: false }).eq('album_id', current.album_id).neq('id', id).eq('is_cover', true);
        if (clearError) throw clearError;
      }
      payload.is_cover = Boolean(changes.is_cover);
    }
    if (!Object.keys(payload).length) throw new Error('Tidak ada perubahan media untuk disimpan.');
    const { data, error } = await requireClient().from('event_documentation_media')
      .update(payload).eq('id', id).select().single();
    if (error) throw error;
    return data;
  }

  async function deleteDocumentationMedia(mediaId) {
    const id = assertDocumentationId(mediaId, 'Media');
    const c = requireClient();
    const { data: media, error: readError } = await c.from('event_documentation_media')
      .select('id,storage_path').eq('id', id).single();
    if (readError) throw readError;
    const { error: storageError } = await c.storage.from(DOCUMENTATION_BUCKET).remove([media.storage_path]);
    if (storageError) throw new Error(`File belum dapat dihapus dari Storage: ${storageError.message}`);
    documentationSignedUrlCache.delete(media.storage_path);
    const { error: rowError } = await c.from('event_documentation_media').delete().eq('id', id);
    if (rowError) throw new Error(`File Storage sudah dihapus, tetapi metadata belum terhapus. Ulangi penghapusan metadata atau hubungi administrator: ${rowError.message}`);
    return { id };
  }

  async function deleteDocumentationAlbum(albumId) {
    const id = assertDocumentationId(albumId, 'Album');
    const c = requireClient();
    const { data: media, error: readError } = await c.from('event_documentation_media')
      .select('id,storage_path').eq('album_id', id);
    if (readError) throw readError;
    const paths = (media || []).map(item => item.storage_path).filter(Boolean);
    for (let i = 0; i < paths.length; i += 100) {
      const batch = paths.slice(i, i + 100);
      const { error } = await c.storage.from(DOCUMENTATION_BUCKET).remove(batch);
      if (error) throw new Error(`Penghapusan album dihentikan karena file Storage gagal dihapus: ${error.message}`);
    }
    paths.forEach(path => documentationSignedUrlCache.delete(path));
    if (media?.length) {
      const { error: mediaError } = await c.from('event_documentation_media').delete().eq('album_id', id);
      if (mediaError) throw new Error(`File Storage sudah dibersihkan, tetapi metadata media belum seluruhnya terhapus: ${mediaError.message}`);
    }
    const { error: albumError } = await c.from('event_documentation_albums').delete().eq('id', id);
    if (albumError) throw albumError;
    return { id, deletedMedia: media?.length || 0 };
  }

  window.KOSPAIBackend = {
    configured, settingsPresent, client, getSessionProfile, loadProfile, signIn, signOut,
    onAuthStateChange, requestPasswordReset, updateOwnPassword,
    loadEvents, insertEvent, updateEvent, deleteEvent, loadTarawihSchedules, saveTarawihSchedules,
    loadMeetingMinutes, insertMeetingMinute, updateMeetingMinute, setMeetingMinuteStatus,
    deleteMeetingMinute, uploadMeetingMinuteFile, removeMeetingMinuteFile, createMeetingMinuteFileUrl,
    loadCashTransactions, insertCashTransaction, updateCashTransaction, voidCashTransaction,
    uploadCashReceipt, attachCashReceipt, removeCashReceipt, createCashReceiptSignedUrl,
    loadCashTransactionAudit,
    loadDocumentationAlbums, loadDocumentationMedia, createDocumentationAlbum, updateDocumentationAlbum,
    setDocumentationAlbumStatus, createDocumentationMediaUrl, uploadDocumentationMedia,
    updateDocumentationMedia, deleteDocumentationMedia, deleteDocumentationAlbum,
    migrateLegacyLocalData
  };
})();
