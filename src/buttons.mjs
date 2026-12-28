// Lets a player move and resize every touch control. Offsets are stored as a
// share of the screen, so they hold on another phone.
const $ = (id) => document.getElementById(id);
const movable = ['joystick', 'fire', 'aim', 'hip', 'jump', 'crouch', 'reload', 'belt', 'minimap'];
export function createButtons(get, set) {
  let layout = get('buttons', {}) || {},
    editing = false,
    picked = null,
    done = null;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  function apply() {
    for (const id of movable) {
      const v = layout[id],
        el = $(id);
      el.style.translate = v ? v.x * innerWidth + 'px ' + v.y * innerHeight + 'px' : '';
      el.style.scale = v?.s && v.s !== 1 ? String(v.s) : '';
    }
  }
  function choose(id) {
    picked = id;
    for (const k of movable) $(k).classList.toggle('picked', k === id);
    $('buttonSize').value = layout[id]?.s ?? 1;
    $('buttonSize').disabled = !id;
  }
  const hits = (e) =>
    movable
      .map((id) => ({ id, r: $(id).getBoundingClientRect() }))
      .filter(({ r }) => e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom)
      .sort((a, b) => a.r.width * a.r.height - b.r.width * b.r.height)[0]?.id;
  const board = $('buttonBoard');
  let drag = null;
  board.onpointerdown = (e) => {
    if (e.target !== board) return;
    const id = hits(e);
    if (!id) return choose(null);
    choose(id);
    const v = (layout[id] ??= { x: 0, y: 0, s: 1 }),
      r = $(id).getBoundingClientRect();
    drag = { id, x: e.clientX, y: e.clientY, from: { ...v }, r };
    board.setPointerCapture(e.pointerId);
  };
  board.onpointermove = (e) => {
    if (!drag) return;
    const { r, from, id } = drag,
      dx = clamp(e.clientX - drag.x, -r.left, innerWidth - r.right),
      dy = clamp(e.clientY - drag.y, -r.top, innerHeight - r.bottom);
    layout[id].x = from.x + dx / innerWidth;
    layout[id].y = from.y + dy / innerHeight;
    apply();
  };
  board.onpointerup = board.onpointercancel = () => (drag = null);
  $('buttonSize').oninput = () => {
    if (!picked) return;
    (layout[picked] ??= { x: 0, y: 0, s: 1 }).s = clamp(+$('buttonSize').value, 0.7, 1.6);
    apply();
  };
  $('buttonReset').onclick = () => {
    layout = {};
    apply();
    choose(null);
  };
  $('buttonDone').onclick = () => {
    editing = false;
    set('buttons', layout);
    choose(null);
    board.classList.add('hidden');
    document.body.classList.remove('editButtons');
    done?.();
  };
  addEventListener('resize', apply);
  apply();
  return {
    active: () => editing,
    edit(after) {
      done = after;
      editing = true;
      choose(null);
      document.body.classList.add('editButtons');
      board.classList.remove('hidden');
    },
  };
}
