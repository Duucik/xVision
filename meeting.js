// A meeting is a temporary view of the existing player. Only the presenter has
// access to the project. Audience frames consist of video + the two chosen layers.
function createMeeting({$, te, video, graphics, menu, toast, togglePlay, pauseForInk,
                        enter, leave, clips, selected, play}) {
  const button = $('meetingBtn'), tools = $('meetingTools');
  const box = $('videoBox'), ink = $('meetingInk'), pen = ink.getContext('2d');
  const picker = $('meetingClips'), brush = $('meetingBrush'), output = $('meetingOutput');
  const undo = $('meetingUndo'), clear = $('meetingClear'), visibility = $('meetingGraphics');
  let active = false, drawing = false, showGraphics = true, dirty = true;
  let stroke = null, pointer = null, drag = null, audience = null, frame = 0;
  let shade = '#ffcb36';
  const lines = [];

  function caption(el, text, title = text) {
    el.title = title;
    el.setAttribute('aria-label', text);
    const span = el.querySelector('span');
    if (span) span.textContent = text;
  }
  function labels() {
    caption(button, te('Собрание','Meeting'), active ? te('Выйти из собрания (Esc)','Exit meeting (Esc)') : te('Показ видео команде','Present to the team'));
    caption(visibility, showGraphics ? te('С рисунками','With drawings') : te('Без рисунков','No drawings'),
      te('Показать или скрыть графику клипа. Кисть останется видна.', 'Show or hide clip graphics. The brush stays visible.'));
    caption(output, audience ? te('Завершить показ','Stop sharing') : te('Показать на экране','Present on screen'));
    caption(brush, te('Кисть','Brush'), te('Рисовать на паузе. ПКМ — очистить.', 'Draw on pause. Right-click to clear.'));
    caption(undo, te('Отменить штрих','Undo stroke'));
    caption(clear, te('Стереть всё','Clear all'));
    caption($('meetingPrevious'), te('Предыдущий клип','Previous clip'));
    caption($('meetingNext'), te('Следующий клип','Next clip'));
    caption($('meetingReplay'), te('Повторить клип','Replay clip'));
    caption($('meetingExit'), te('Выйти','Exit'));
    picker.setAttribute('aria-label', te('Клипы из журнала','Journal clips'));
    $('meetingGrip').title = te('Перетащите кисть','Drag to move the brush');
    $('meetingColor').title = te('Цвет кисти','Brush colour');
    $('meetingColor').setAttribute('aria-label', $('meetingColor').title);
    output.setAttribute('aria-pressed', String(!!audience));
    button.setAttribute('aria-pressed', String(active));
    visibility.setAttribute('aria-pressed', String(showGraphics));
    brush.setAttribute('aria-pressed', String(drawing));
  }

  function refreshSelection() {
    if (!active) return;
    picker.value = selected() || '';
    if (picker.selectedIndex < 0) picker.selectedIndex = 0;
    const i = picker.selectedIndex;
    $('meetingPrevious').disabled = i <= 1;
    $('meetingReplay').disabled = i < 1;
    $('meetingNext').disabled = i >= picker.options.length - 1;
  }
  function refresh() {
    if (!active) return;
    const items = clips().filter(c => !c.intervalUntil);
    picker.replaceChildren(new Option(items.length ? te('Выбрать клип','Select clip') : te('Видео матча','Match video'), ''));
    picker.firstChild.disabled = true;
    picker.disabled = !items.length;
    for (const c of items) picker.add(new Option(c.name, c.id));
    refreshSelection();
  }
  function pick(index) {
    const id = picker.options[index]?.value;
    const clip = id && clips().find(c => c.id === id);
    if (clip) { erase(); play(clip); }
    picker.blur();
  }
  picker.onchange = () => pick(picker.selectedIndex);
  $('meetingPrevious').onclick = () => pick(picker.selectedIndex - 1);
  $('meetingNext').onclick = () => pick(Math.max(1, picker.selectedIndex + 1));
  $('meetingReplay').onclick = () => pick(picker.selectedIndex);

  function drawLine(line) {
    const points = line.points, w = ink.width, h = ink.height;
    pen.lineWidth = Math.max(3, w / 300);
    pen.strokeStyle = line.color;
    pen.lineCap = pen.lineJoin = 'round';
    pen.beginPath();
    pen.moveTo(points[0].x * w, points[0].y * h);
    for (let i=1; i<points.length; i++) {
      const a = points[i-1], b = points[i];
      pen.quadraticCurveTo(a.x*w, a.y*h, (a.x+b.x)*w/2, (a.y+b.y)*h/2);
    }
    const last = points[points.length-1];
    pen.lineTo(last.x*w + 0.01, last.y*h);
    pen.stroke();
  }
  function repaint() {
    pen.clearRect(0,0,ink.width,ink.height);
    for (const line of lines) drawLine(line);
    undo.disabled = clear.disabled = lines.length === 0;
    dirty = true;
  }
  function erase() {
    stroke = pointer = null;
    lines.length = 0;
    repaint();
  }
  function setBrush(on) {
    drawing = on;
    brush.setAttribute('aria-pressed', String(on));
    ink.classList.toggle('drawing', on);
    stroke = pointer = null;
  }
  function point(e) {
    const r = ink.getBoundingClientRect();
    return {x:(e.clientX-r.left)/r.width, y:(e.clientY-r.top)/r.height};
  }
  brush.onclick = () => setBrush(!drawing);
  clear.onclick = erase;
  undo.onclick = () => { stroke = pointer = null; lines.pop(); repaint(); };
  $('meetingColor').oninput = e => { shade = e.target.value; setBrush(true); };
  ink.oncontextmenu = e => { e.preventDefault(); erase(); };
  ink.onclick = e => { if (!drawing && e.button === 0) togglePlay(); };
  ink.onpointerdown = e => {
    if (!drawing || !e.isPrimary || e.button !== 0) return;
    pauseForInk();
    pointer = e.pointerId;
    ink.setPointerCapture(pointer);
    stroke = {color:shade, points:[point(e)]};
    lines.push(stroke);
    repaint();
  };
  ink.onpointermove = e => {
    if (!stroke || e.pointerId !== pointer) return;
    stroke.points.push(point(e));
    repaint();
  };
  ink.onpointerup = ink.onpointercancel = ink.onlostpointercapture = e => {
    if (e.pointerId !== pointer) return;
    if (stroke && e.type === 'pointerup') {
      stroke.points.push(point(e));
      repaint();
    }
    stroke = pointer = null;
  };
  function resetOnPlayback() {
    if (!active) return;
    if (lines.length) erase();
    dirty = true;
  }
  video.addEventListener('play', resetOnPlayback);
  video.addEventListener('seeking', resetOnPlayback);
  video.addEventListener('seeked', () => { dirty = true; });
  video.addEventListener('pause', () => { dirty = true; });

  function place(x,y) {
    const parent = tools.parentElement;
    tools.style.left = Math.max(6, Math.min(x, parent.clientWidth - tools.offsetWidth - 6)) + 'px';
    tools.style.top = Math.max(6, Math.min(y, parent.clientHeight - tools.offsetHeight - 6)) + 'px';
    tools.style.bottom = tools.style.right = 'auto';
  }
  const grip = $('meetingGrip');
  grip.onpointerdown = e => {
    if (e.button !== 0) return;
    drag = {x:e.clientX - tools.offsetLeft, y:e.clientY - tools.offsetTop};
    grip.setPointerCapture(e.pointerId);
  };
  grip.onpointermove = e => { if (drag) place(e.clientX-drag.x, e.clientY-drag.y); };
  grip.onlostpointercapture = () => { drag = null; };
  new ResizeObserver(() => {
    if (!active) return;
    if (tools.style.left) place(tools.offsetLeft, tools.offsetTop);
    ink.width = Math.max(1, Math.round(box.clientWidth * devicePixelRatio));
    ink.height = Math.max(1, Math.round(box.clientHeight * devicePixelRatio));
    repaint();
  }).observe(box);
  visibility.onclick = () => {
    showGraphics = !showGraphics;
    box.classList.toggle('meeting-clean', !showGraphics);
    dirty = true;
    labels();
  };

  function stopOutput() {
    cancelAnimationFrame(frame);
    frame = 0;
    const old = audience;
    audience = null;
    if (old && !old.closed) old.close();
    labels();
  }
  function present(target) {
    if (!active || audience) return;
    try {
      audience = window.open('about:blank', 'xv-audience-' + target);
      if (!audience) throw Error('window');
      const doc = audience.document;
      doc.title = te('xVision — Экран команды', 'xVision — Team screen');
      doc.body.style.cssText = 'background:#000;margin:0;overflow:hidden';
      const view = doc.createElement('canvas');
      view.style.cssText = 'display:block;width:100vw;height:100vh;object-fit:contain;cursor:none';
      doc.body.replaceChildren(view);
      const ctx = view.getContext('2d', {alpha:false});
      if (!ctx) throw Error('canvas');
      audience.addEventListener('keydown', e => {
        if (e.code === 'Escape') stopOutput();
        if (e.code === 'Space' && !e.repeat) { e.preventDefault(); togglePlay(); }
      });
      view.ondblclick = () => {
        if (doc.fullscreenElement) doc.exitFullscreen();
        else view.requestFullscreen().catch(() => {});
      };
      dirty = true;
      function paint() {
        if (!audience || audience.closed) { stopOutput(); return; }
        if (video.readyState >= 2 && (dirty || !video.paused)) {
          const w = video.videoWidth, h = video.videoHeight;
          if (w && h) {
            if (view.width !== w || view.height !== h) { view.width = w; view.height = h; }
            ctx.drawImage(video,0,0,w,h);
            if (showGraphics && graphics.width && graphics.height) ctx.drawImage(graphics,0,0,w,h);
            if (lines.length) ctx.drawImage(ink,0,0,w,h);
            dirty = false;
          }
        }
        frame = requestAnimationFrame(paint);
      }
      paint();
      labels();
      if (target === 'window') toast(te('В видеозвонке выберите окно «xVision — Экран команды».','Share the “xVision — Team screen” window in your call.'));
    } catch (e) {
      stopOutput();
      toast(te('Не удалось открыть экран команды. Проверьте подключение монитора.', 'Cannot open team screen. Check the display connection.'),true);
    }
  }
  output.onclick = async () => {
    if (audience) return stopOutput();
    let displays = [];
    try { displays = await window.api.meetingDisplays(); } catch (_) {}
    if (!active || audience) return;
    const bounds = output.getBoundingClientRect();
    const items = displays.map((d,i) => ({
      icon:'display', label:(d.label || te('Экран ','Display ') + (i+1)) + ' · ' + d.size.width + ' × ' + d.size.height,
      run: () => present(d.id)
    }));
    items.push({icon:'display', label:te('Окно для видеозвонка','Window for screen sharing'), run: () => present('window')});
    menu(bounds.left,bounds.bottom+6,items);
  };
  function close() {
    if (!active) return;
    active = false;
    stopOutput();
    setBrush(false);
    erase();
    showGraphics = true;
    box.classList.remove('meeting-clean');
    document.body.classList.remove('meeting');
    leave();
    labels();
  }
  button.onclick = () => {
    if (active) return close();
    if (!enter()) return;
    active = true;
    document.body.classList.add('meeting');
    labels();
    erase();
    refresh();
  };
  $('meetingExit').onclick = close;
  window.addEventListener('pagehide', close);
  return {
    get active() { return active; },
    close, labels, refresh, refreshSelection,
    invalidate() { dirty = true; },
    toggleBrush() { setBrush(!drawing); },
    key(e) {
      if (e.code === 'Escape') close();
      else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') undo.click();
      else if (e.code === 'Delete' || e.code === 'Backspace') erase();
      else if (e.code === 'PageDown') $('meetingNext').click();
      else if (e.code === 'PageUp') $('meetingPrevious').click();
      else return false;
      e.preventDefault();
      return true;
    }
  };
}
