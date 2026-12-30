
(() => {
  'use strict';

  const backend = window.KOSPAIBackend;
  const toast = window.KOSPAIToast || (message => alert(message));

  const pad = value => String(value).padStart(2, '0');

  const toKey = date =>
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

  const fromKey = key => {
    const [year, month, day] = String(key).split('-').map(Number);
    return new Date(year, month - 1, day);
  };

  const isValidDateKey = key => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(key))) return false;
    const date = fromKey(key);
    return !Number.isNaN(date.getTime()) && toKey(date) === key;
  };

  const fmt = (key, options = {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  }) => key
    ? new Intl.DateTimeFormat('id-ID', options).format(fromKey(key))
    : 'Belum ditetapkan';

  const allDates = event => {
    if (Array.isArray(event.dates) && event.dates.length) {
      return event.dates;
    }

    if (!event.startDate) return [];

    const dates = [];
    const current = fromKey(event.startDate);
    const end = fromKey(event.endDate || event.startDate);

    while (current <= end && dates.length < 370) {
      dates.push(toKey(current));
      current.setDate(current.getDate() + 1);
    }

    return dates;
  };

  const occurs = (event, key) => allDates(event).includes(key);

  const rangeText = event =>
    Array.isArray(event.dates) && event.dates.length > 1
      ? [...event.dates].sort().map(date => fmt(date)).join(' · ')
      : event.endDate && event.endDate !== event.startDate
        ? `${fmt(event.startDate)} – ${fmt(event.endDate)}`
        : fmt(event.startDate);

  const uid = () =>
    window.crypto?.randomUUID?.() ||
    `agenda-${Date.now()}-${Math.random().toString(16).slice(2)}`;

  // =========================================================
  // 1. MODUL KALENDER DAN PENGELOLAAN AGENDA
  // =========================================================

  const calendar = document.getElementById('calendar-grid');

  if (calendar) initAgenda();

  async function initAgenda() {
    const month = document.getElementById('agenda-month');
    const year = document.getElementById('agenda-year');
    const picker = document.getElementById('agenda-date-picker');

    const label = document.getElementById('calendar-month-label');
    const selectedLabel = document.getElementById('selected-date-label');
    const selectedBox = document.getElementById('selected-date-events');

    const list = document.getElementById('agenda-list');
    const count = document.getElementById('agenda-count');
    const empty = document.getElementById('agenda-empty');

    const dialog = document.getElementById('agenda-dialog');
    const form = document.getElementById('agenda-form');

    const startInput = document.getElementById('event-start');
    const endInput = document.getElementById('event-end');
    const titleInput = document.getElementById('event-title');
    const categoryInput = document.getElementById('event-category');
    const timeInput = document.getElementById('event-time');
    const locationInput = document.getElementById('event-location');
    const responsibleInput = document.getElementById('event-responsible');
    const descriptionInput = document.getElementById('event-description');
    const datesInput = document.getElementById('event-dates');

    const dialogHeading = dialog.querySelector('.dialog-head h2');
    const submitButton = form.querySelector('button[type="submit"]');

    let editingEventId = null;
    let submittingAgenda = false;

    const { profile } = await backend.getSessionProfile();
    const canEdit = ['admin', 'editor'].includes(profile?.role);

    document.querySelectorAll('[data-can-edit]').forEach(element => {
      element.hidden = !canEdit;
    });

    let events = [];

    try {
      events = await backend.loadEvents();
    } catch (error) {
      toast(`Agenda gagal dimuat: ${error.message}`);
    }

    const today = new Date();
    let y = 2027;
    let m = 0;
    let selected = '2027-01-07';

    for (let value = 2026; value <= 2035; value++) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = value;
      if (value === 2027) option.selected = true;
      year.appendChild(option);
    }

    month.value = '0';
    picker.value = selected;

// Agenda bawaan tetap dapat diedit oleh Admin/Editor.
// Pembatasan fixed hanya berlaku pada penghapusan agenda.
const isAgendaEditable = event =>
  Boolean(event) && event.editable !== false;

const isAgendaDeletable = event =>
  Boolean(event) && event.deletable !== false;

    function setSelected(key, sync = true) {
      selected = key;
      const date = fromKey(key);
      y = date.getFullYear();
      m = date.getMonth();

      if (sync) {
        month.value = String(m);
        year.value = String(y);
        picker.value = key;
      }

      render();
    }

    function renderCalendar() {
      label.textContent = new Intl.DateTimeFormat('id-ID', {
        month: 'long',
        year: 'numeric'
      }).format(new Date(y, m, 1));

      calendar.replaceChildren();

      ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'].forEach(day => {
        const element = document.createElement('div');
        element.className = 'weekday';
        element.textContent = day;
        calendar.appendChild(element);
      });

      const firstDay = new Date(y, m, 1).getDay();
      const numberOfDays = new Date(y, m + 1, 0).getDate();

      for (let index = 0; index < firstDay; index++) {
        const blank = document.createElement('span');
        blank.className = 'day blank';
        calendar.appendChild(blank);
      }

      for (let day = 1; day <= numberOfDays; day++) {
        const key = `${y}-${pad(m + 1)}-${pad(day)}`;
        const matches = events.filter(event => occurs(event, key));
        const button = document.createElement('button');

        button.type = 'button';
        button.className = 'day';
        button.textContent = day;

        if (key === selected) button.classList.add('selected');
        if (key === toKey(today)) button.classList.add('today');
        if (matches.length) button.classList.add('has-event');

        button.setAttribute('aria-label',
          `${fmt(key, {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric'
          })}${matches.length ? ', ada agenda' : ''}`
        );

        button.addEventListener('click', () => setSelected(key));
        calendar.appendChild(button);
      }
    }

    function renderSelected() {
      selectedLabel.textContent = fmt(selected, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric'
      });

      selectedBox.replaceChildren();
      const matches = events.filter(event => occurs(event, selected));

      if (!matches.length) {
        const paragraph = document.createElement('p');
        paragraph.className = 'muted';
        paragraph.textContent = 'Belum ada agenda pada tanggal ini.';
        selectedBox.appendChild(paragraph);
        return;
      }

      matches.forEach(event => {
        const box = document.createElement('article');
        box.className = 'selected-event';

        const category = document.createElement('small');
        category.textContent = event.category || 'Kegiatan';

        const title = document.createElement('strong');
        title.textContent = event.title;

        const link = document.createElement('a');
        link.href = event.id === 'berlian'
          ? 'berlian.html'
          : `agenda-detail.html?id=${encodeURIComponent(event.id)}`;
        link.textContent = event.id === 'berlian'
          ? 'Buka BERLIAN →'
          : 'Detail kegiatan →';

        box.append(category, title, link);
        selectedBox.appendChild(box);
      });
    }

    function renderList() {
      const filtered = [...events]
        .filter(event => allDates(event).some(key => {
          const date = fromKey(key);
          return date.getFullYear() === Number(year.value) &&
            date.getMonth() === Number(month.value);
        }))
        .sort((a, b) => String(a.startDate).localeCompare(String(b.startDate)));

      list.replaceChildren();
      count.textContent = `${filtered.length} kegiatan`;
      empty.hidden = filtered.length > 0;

      filtered.forEach(event => {
        const card = document.createElement('article');
        card.className = 'event-row';

        const dateBox = document.createElement('div');
        dateBox.className = 'event-date';
        const date = fromKey(event.startDate);

        const day = document.createElement('strong');
        day.textContent = pad(date.getDate());

        const monthLabel = document.createElement('span');
        monthLabel.textContent = new Intl.DateTimeFormat('id-ID', {
          month: 'short'
        }).format(date).replace('.', '').toUpperCase();

        const yearLabel = document.createElement('small');
        yearLabel.textContent = date.getFullYear();
        dateBox.append(day, monthLabel, yearLabel);

        const body = document.createElement('div');
        body.className = 'event-body';

        const category = document.createElement('small');
        category.textContent = event.category || 'Kegiatan';

        const heading = document.createElement('h3');
        heading.textContent = event.title;

        const description = document.createElement('p');
        description.textContent = event.description || 'Deskripsi belum ditambahkan.';

        const when = document.createElement('p');
        when.className = 'event-when';
        when.textContent = rangeText(event);

        body.append(category, heading, description, when);

        const actions = document.createElement('div');
        actions.className = 'event-actions';

        const detailLink = document.createElement('a');
        detailLink.href = event.id === 'berlian'
          ? 'berlian.html'
          : `agenda-detail.html?id=${encodeURIComponent(event.id)}`;
        detailLink.textContent = event.id === 'berlian'
          ? 'Kelola BERLIAN →'
          : 'Detail →';
        actions.appendChild(detailLink);

        if (canEdit && isAgendaEditable(event)) {
          const editButton = document.createElement('button');
          editButton.type = 'button';
          editButton.className = 'edit-link';
          editButton.textContent = 'Edit';
          editButton.setAttribute('aria-label', `Edit agenda ${event.title}`);
          editButton.addEventListener('click', () => openEditDialog(event));
          actions.appendChild(editButton);
        }

        if (canEdit && isAgendaDeletable(event)) {
          const deleteButton = document.createElement('button');
          deleteButton.type = 'button';
          deleteButton.className = 'danger-link';
          deleteButton.textContent = 'Hapus';

          deleteButton.addEventListener('click', async () => {
            if (!confirm(`Hapus agenda ${event.title}?`)) return;

            try {
              await backend.deleteEvent(event.id);
              events = await backend.loadEvents();
              render();
              toast('Agenda dihapus.');
            } catch (error) {
              toast(`Gagal menghapus agenda: ${error.message}`);
            }
          });

          actions.appendChild(deleteButton);
        }

        card.append(dateBox, body, actions);
        list.appendChild(card);
      });
    }

    function render() {
      renderCalendar();
      renderSelected();
      renderList();
    }

    month.addEventListener('change', () => {
      m = Number(month.value);
      y = Number(year.value);

      const day = Math.min(
        fromKey(selected).getDate(),
        new Date(y, m + 1, 0).getDate()
      );

      setSelected(`${y}-${pad(m + 1)}-${pad(day)}`);
    });

    year.addEventListener('change', () => {
      y = Number(year.value);

      const day = Math.min(
        fromKey(selected).getDate(),
        new Date(y, m + 1, 0).getDate()
      );

      setSelected(`${y}-${pad(m + 1)}-${pad(day)}`);
    });

    picker.addEventListener('change', () => {
      if (picker.value) setSelected(picker.value);
    });

    document.getElementById('calendar-prev')
      .addEventListener('click', () => {
        const date = new Date(y, m - 1, 1);
        setSelected(`${date.getFullYear()}-${pad(date.getMonth() + 1)}-01`);
      });

    document.getElementById('calendar-next')
      .addEventListener('click', () => {
        const date = new Date(y, m + 1, 1);
        setSelected(`${date.getFullYear()}-${pad(date.getMonth() + 1)}-01`);
      });

    document.getElementById('agenda-today')
      .addEventListener('click', () => setSelected(toKey(new Date())));

    // =======================================================
    // 2. DIALOG TAMBAH AGENDA
    // =======================================================

    function openDialog() {
      if (!canEdit) return;

      editingEventId = null;
      form.reset();
      startInput.value = selected;
      endInput.value = selected;
      datesInput.value = '';
      dialogHeading.textContent = 'Tambah agenda';
      submitButton.textContent = 'Simpan agenda →';
      dialog.showModal();
    }

    // =======================================================
    // 3. DIALOG EDIT AGENDA
    // =======================================================

    function openEditDialog(event) {
      if (!canEdit || !isAgendaEditable(event)) return;

      editingEventId = event.id;
      form.reset();

      titleInput.value = event.title || '';

      const category = event.category || 'Kegiatan';
      const categoryExists = [...categoryInput.options]
        .some(option => option.value === category);

      if (!categoryExists) {
        const option = document.createElement('option');
        option.value = category;
        option.textContent = category;
        categoryInput.appendChild(option);
      }

      categoryInput.value = category;
      timeInput.value = event.time || '';
      locationInput.value = event.location || '';
      responsibleInput.value = event.responsible || '';
      descriptionInput.value = event.description || '';
      startInput.value = event.startDate || '';
      endInput.value = event.endDate || event.startDate || '';
      datesInput.value = Array.isArray(event.dates)
        ? event.dates.join(', ')
        : '';

      dialogHeading.textContent = 'Edit agenda';
      submitButton.textContent = 'Simpan perubahan →';
      dialog.showModal();
    }

    document.getElementById('open-agenda-dialog')
      .addEventListener('click', openDialog);

    document.getElementById('add-agenda-for-date')
      .addEventListener('click', openDialog);

    document.getElementById('close-agenda-dialog')
      .addEventListener('click', () => dialog.close());

    document.getElementById('cancel-agenda')
      .addEventListener('click', () => dialog.close());

    dialog.addEventListener('click', event => {
      if (event.target === dialog) dialog.close();
    });

    // =======================================================
    // 4. SIMPAN AGENDA BARU DAN PERUBAHAN AGENDA
    // =======================================================

    form.addEventListener('submit', async event => {
      event.preventDefault();

      if (!canEdit) {
        toast('Akses Admin/Editor diperlukan untuk mengelola agenda.');
        return;
      }

      if (submittingAgenda) return;

      const formData = new FormData(form);
      const title = String(formData.get('title') || '').trim();
      const startValue = String(formData.get('startDate') || '').trim();
      const endValue = String(formData.get('endDate') || startValue).trim();
      const rawDates = String(formData.get('dates') || '').trim();

      let specialDates = [];
      let startDate = startValue;
      let endDate = endValue;

      if (rawDates) {
        const enteredDates = rawDates
          .split(/[\n,;]+/)
          .map(value => value.trim())
          .filter(Boolean);

        if (!enteredDates.length || enteredDates.some(value => !isValidDateKey(value))) {
          toast('Format tanggal khusus tidak valid. Gunakan format YYYY-MM-DD, pisahkan dengan koma atau baris baru.');
          return;
        }

        specialDates = [...new Set(enteredDates)].sort();
        startDate = specialDates[0];
        endDate = specialDates[specialDates.length - 1];
      } else {
        if (!isValidDateKey(startDate) || !isValidDateKey(endDate) || endDate < startDate) {
          toast('Periksa tanggal mulai dan tanggal selesai agenda.');
          return;
        }
      }

      if (!title) {
        toast('Nama agenda wajib diisi.');
        titleInput.focus();
        return;
      }

      const isEditing = Boolean(editingEventId);
      const existingEvent = isEditing
        ? events.find(item => item.id === editingEventId)
        : null;

      if (isEditing && (!existingEvent || !isAgendaEditable(existingEvent))) {
        toast('Agenda tidak ditemukan atau tidak dapat diedit.');
        return;
      }

      const record = {
        id: isEditing ? existingEvent.id : `custom-${uid()}`,
        title,
        category: String(formData.get('category') || 'Kegiatan').trim() || 'Kegiatan',
        description: String(formData.get('description') || '').trim(),
        startDate,
        endDate,
        dates: specialDates,
        time: String(formData.get('time') || '').trim(),
        location: String(formData.get('location') || '').trim(),
        responsible: String(formData.get('responsible') || '').trim(),
        isPublished: existingEvent?.isPublished ?? true
      };

      submittingAgenda = true;
      submitButton.disabled = true;
      submitButton.textContent = isEditing ? 'Menyimpan perubahan...' : 'Menyimpan agenda...';

      try {
        if (isEditing) {
          await backend.updateEvent(record);
        } else {
          await backend.insertEvent(record);
        }

        editingEventId = null;
        dialog.close();
        form.reset();

        let reloadSucceeded = true;

        try {
          events = await backend.loadEvents();
        } catch (reloadError) {
          reloadSucceeded = false;

          if (isEditing) {
            events = events.map(item => item.id === record.id
              ? { ...item, ...record, fixed: item.fixed }
              : item
            );
          } else {
            events.push({ ...record, fixed: false });
          }
        }

        setSelected(startDate);

        if (reloadSucceeded) {
          toast(isEditing
            ? 'Perubahan agenda berhasil disimpan.'
            : 'Agenda berhasil disimpan.'
          );
        } else {
          toast('Agenda berhasil disimpan, tetapi daftar belum dapat dimuat ulang. Muat ulang halaman untuk menyegarkan data.');
        }
      } catch (error) {
        console.error(error);
        toast(`Gagal menyimpan agenda: ${error.message}`);
      } finally {
        submittingAgenda = false;
        submitButton.disabled = false;
        submitButton.textContent = editingEventId
          ? 'Simpan perubahan →'
          : 'Simpan agenda →';
      }
    });

    // =======================================================
    // 5. UNDUH SELURUH AGENDA
    // =======================================================

    document.getElementById('download-all-calendar')
      .addEventListener('click', () => {
        downloadICS(events, 'agenda-kemenag-ospai.ics');
      });

    render();
  }

  // =========================================================
  // 13. MODUL DETAIL AGENDA
  // =========================================================

  const detail = document.getElementById('agenda-detail-content');

  if (detail) initDetail();

  async function initDetail() {

    const id = new URLSearchParams(location.search).get('id');

    const title = document.getElementById('event-title-display');
    const desc = document.getElementById('event-description-display');
    const meta = document.getElementById('event-meta-display');

    const download = document.getElementById('event-download-calendar');
    const berlian = document.getElementById('open-berlian-page');

    try {

      const event = (await backend.loadEvents())
        .find(e => e.id === id);

      if (!event) {

        title.textContent = 'Agenda tidak ditemukan';

        desc.textContent =
          'Kembali ke kalender untuk melihat agenda yang tersedia.';

        download.disabled = true;

        return;
      }

      document.title = `${event.title} | Kemenag OSPAI`;

      title.textContent = event.title;

      desc.textContent =
        event.description || 'Deskripsi belum ditambahkan.';

      meta.replaceChildren();

      [
        ['Tanggal', rangeText(event)],
        ['Waktu', event.time || 'Belum ditetapkan'],
        ['Lokasi', event.location || 'Belum ditetapkan'],
        ['Penanggung jawab', event.responsible || 'Belum ditetapkan']
      ].forEach(([k, v]) => {

        const b = document.createElement('div');
        b.className = 'meta-item';

        const a = document.createElement('small');
        a.textContent = k;

        const s = document.createElement('strong');
        s.textContent = v;

        b.append(a, s);

        meta.appendChild(b);
      });

      if (id === 'berlian') berlian.hidden = false;

      download.addEventListener('click', () => {
        downloadICS([event], `${event.id}.ics`);
      });

    } catch (err) {

      title.textContent = 'Tidak dapat memuat agenda';
      desc.textContent = err.message;

      download.disabled = true;
    }
  }

  // =========================================================
  // 14. MODUL JADWAL IMAM BERLIAN
  // =========================================================

  const imamBody = document.getElementById('imam-schedule-body');

  if (imamBody) initImam();

  async function initImam() {

    const start = new Date(2027, 1, 10);
    const end = new Date(2027, 2, 3);

    const dates = [];

    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      dates.push(toKey(d));
    }

    let values = {};

    const { profile } = await backend.getSessionProfile();

    const canEdit = ['admin', 'editor'].includes(profile?.role);

    try {

      values = await backend.loadTarawihSchedules();

    } catch (err) {

      toast(`Jadwal gagal dimuat: ${err.message}`);
    }

    const fill = document.getElementById('imam-filled-count');
    const blank = document.getElementById('imam-empty-count');
    const save = document.getElementById('save-imam-schedule');

    save.hidden = !canEdit;

    dates.forEach((date, i) => {

      const tr = document.createElement('tr');

      const td1 = document.createElement('td');
      const td2 = document.createElement('td');
      const td3 = document.createElement('td');
      const td4 = document.createElement('td');
      const td5 = document.createElement('td');

      td1.textContent = i + 1;
      td2.textContent = fmt(date);
      td3.textContent = fmt(date, { weekday: 'long' });

      const input = document.createElement('input');

      input.className = 'imam-input';
      input.type = 'text';
      input.maxLength = 100;

      input.placeholder = canEdit
        ? 'Nama imam'
        : 'Belum ditetapkan';

      input.value = values[date] || '';
      input.readOnly = !canEdit;
      input.dataset.date = date;

      const status = document.createElement('span');

      status.className = 'status-pill';
      status.dataset.status = date;

      td4.appendChild(input);
      td5.appendChild(status);

      input.addEventListener('input', update);

      tr.append(td1, td2, td3, td4, td5);

      imamBody.appendChild(tr);
    });

    function update() {

      const inputs = [
        ...imamBody.querySelectorAll('.imam-input')
      ];

      const filled = inputs.filter(x => x.value.trim()).length;

      fill.textContent = filled;
      blank.textContent = inputs.length - filled;

      inputs.forEach(x => {

        const st = imamBody.querySelector(
          `[data-status="${x.dataset.date}"]`
        );

        st.textContent = x.value.trim()
          ? 'Terisi'
          : 'Belum diisi';

        st.classList.toggle(
          'filled',
          Boolean(x.value.trim())
        );
      });
    }

    update();

    save.addEventListener('click', async () => {

      const data = Object.fromEntries(
        [...imamBody.querySelectorAll('.imam-input')]
          .map(x => [x.dataset.date, x.value.trim()])
      );

      try {

        await backend.saveTarawihSchedules(data);

        values = data;

        toast('Jadwal imam tersimpan di Supabase.');

        update();

      } catch (err) {

        toast(`Gagal menyimpan jadwal: ${err.message}`);
      }
    });

    document.getElementById('download-imam-csv')
      .addEventListener('click', () => {

        const rows = [
          ['No', 'Tanggal', 'Hari', 'Nama Imam'],
          ...dates.map((date, i) => [
            i + 1,
            fmt(date),
            fmt(date, { weekday: 'long' }),
            values[date] || ''
          ])
        ];

        const csv = rows
          .map(row =>
            row.map(v =>
              `"${String(v).replace(/"/g, '""')}"`
            ).join(',')
          )
          .join('\r\n');

        downloadBlob(
          '\ufeff' + csv,
          'jadwal-imam-berlian-2027.csv',
          'text/csv;charset=utf-8'
        );
      });

    document.getElementById('print-imam-schedule')
      .addEventListener('click', () => window.print());
  }

  // =========================================================
  // 15. FUNGSI UNDUH KALENDER ICS
  // =========================================================

  function downloadICS(events, filename) {

    const parts = [];

    const plusOne = key => {
      const d = fromKey(key);

      d.setDate(d.getDate() + 1);

      return toKey(d);
    };

    events.forEach(ev => {

      const occurrences = Array.isArray(ev.dates) && ev.dates.length
        ? ev.dates.map(start => ({
            start,
            end: plusOne(start)
          }))
        : [{
            start: ev.startDate,
            end: plusOne(ev.endDate || ev.startDate)
          }];

      occurrences.forEach((period, i) => {

        const esc = s =>
          String(s || '')
            .replace(/\\/g, '\\\\')
            .replace(/\n/g, '\\n')
            .replace(/,/g, '\\,')
            .replace(/;/g, '\\;');

        const stamp = new Date()
          .toISOString()
          .replace(/[-:]/g, '')
          .replace(/\.\d{3}Z$/, 'Z');

        parts.push([
          'BEGIN:VEVENT',
          `UID:${ev.id}-${period.start}-${i}@kemenag-ospai`,
          `DTSTAMP:${stamp}`,
          `DTSTART;VALUE=DATE:${period.start.replace(/-/g, '')}`,
          `DTEND;VALUE=DATE:${period.end.replace(/-/g, '')}`,
          `SUMMARY:${esc(ev.title)}`,
          `DESCRIPTION:${esc(ev.description)}`,
          'END:VEVENT'
        ].join('\r\n'));
      });
    });

    downloadBlob(
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Kemenag OSPAI//Agenda//ID',
        ...parts,
        'END:VCALENDAR'
      ].join('\r\n'),
      filename,
      'text/calendar;charset=utf-8'
    );
  }

  // =========================================================
  // 16. FUNGSI UNDUH FILE
  // =========================================================

  function downloadBlob(content, name, type) {

    const blob = new Blob([content], { type });

    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');

    a.href = url;
    a.download = name;

    document.body.appendChild(a);

    a.click();
    a.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

})();