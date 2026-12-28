// Only preferences, the random World credential and blocked World IDs persist.
// A socket transition drops every message, draft and World subscription.
function read(key) {
  try { return localStorage.getItem('cow:chat:' + key); } catch { return null; }
}
function store(key, value) {
  try { localStorage.setItem('cow:chat:' + key, value); } catch {}
}
function node(tag, text, className) {
  const n = document.createElement(tag);
  if (text) n.textContent = text;
  if (className) n.className = className;
  return n;
}
function button(text, action) {
  const n = node('button', text);
  n.type = 'button';
  n.onclick = action;
  return n;
}
const channels = {team:'Team', all:'Match', direct:'Direct', world:'World'};
const tag = (name,id) => name + ' · ' + id.slice(0,5).toUpperCase();
export function createChat(trigger,send,onChat) {
  let enabled = read('off') !== '1', id, worldId, waiting, worldTimer, channel='team', editing=false;
  let key = read('key'), players=[], feed=[];
  let blocks = new Set();
  try {
    const ids=JSON.parse(read('blocks'));
    if (Array.isArray(ids)) blocks=new Set(ids.filter(v=>typeof v==='string' && /^[0-9a-f]{32}$/.test(v)).slice(-80));
  } catch {}
  const muted = new Set();
  const panel=node('dialog'), head=node('div',null,'chat-head'), tabs=node('div',null,'chat-tabs'),
    body=node('div',null,'chat-log'), details=node('div',null,'chat-target'), options=node('div',null,'chat-options'),
    note=node('div',null,'chat-note'), form=node('form'), input=node('input'), target=node('select'),
    submit=node('button','Send'), settings=button('Manage',()=>{editing=!editing; render();}),
    close=button('Close',()=>panel.close());
  panel.id='matchChat';
  panel.setAttribute('aria-label','Text chat');
  close.setAttribute('aria-label','Close chat');
  head.append(node('strong','COMMS'),settings,close);
  target.setAttribute('aria-label','Select a direct recipient');
  target.onchange=()=>{input.value='';render();};
  const tabButtons={};
  for (const [mode,label] of Object.entries(channels)) {
    const tab=button(label,()=>{
      if (mode!==channel) input.value='';
      channel=mode;
      render();
    });
    tabButtons[mode]=tab;
    tabs.append(tab);
  }
  body.setAttribute('role','log');
  body.setAttribute('aria-label','Messages');
  note.setAttribute('role','status');
  input.maxLength=140;
  input.autocomplete='off';
  input.enterKeyHint='send';
  input.setAttribute('aria-label','Message');
  form.append(input,submit);
  panel.append(head,tabs,details,body,options,note,form);
  document.body.append(panel);
  function resize() {
    if (!panel.open) return;
    const v=window.visualViewport;
    panel.classList.toggle('keyboard',!!v && v.height < 245 && document.activeElement===input);
    panel.style.setProperty('--chatH',(v?.height || innerHeight)+'px');
    panel.style.setProperty('--chatT',(v?.offsetTop || 0)+'px');
  }
  window.visualViewport?.addEventListener('resize',resize);
  window.visualViewport?.addEventListener('scroll',resize);
  trigger.onclick=()=>{
    if (!id || panel.open) return;
    onChat(true);
    editing=!enabled;
    panel.showModal();
    resize();
    render();
  };
  panel.onclick=(event)=>{
    if (event.target !== panel) return;
    const r = panel.getBoundingClientRect();
    if (event.clientX<r.left || event.clientX>r.right || event.clientY<r.top || event.clientY>r.bottom) panel.close();
  };
  panel.onclose=()=>{
    input.value='';
    onChat(false);
    trigger.blur();
  };
  function publish() {
    return send({type:'chat-settings',enabled,muted:[...muted,...blocks]});
  }
  function endWorld() {
    clearTimeout(worldTimer);
    waiting=false;
    worldId=null;
    feed=feed.filter(m=>m.channel!=='world');
    if (channel==='world') input.value='';
  }
  function toggleWorld() {
    if (worldId || waiting) {
      send({type:'world',enabled:false});
      endWorld();
    } else {
      if (!key) {
        key=crypto.randomUUID();
        store('key',key);
      }
      if (!send({type:'world',enabled:true,credential:key})) {
        note.textContent='Unable to join. Try again when connected.';
        return;
      }
      waiting=true;
      worldTimer=setTimeout(()=>{
        if (!waiting) return;
        toggleWorld();
        note.textContent='World unavailable. Try again later.';
      },7000);
    }
    render();
  }
  function toggleEnabled() {
    enabled=!enabled;
    if (!publish()) {
      enabled=!enabled;
      note.textContent='Connection busy. Try again.';
      return;
    }
    store('off',enabled?'0':'1');
    feed=[];
    endWorld();
    channel='team';
    input.value='';
    editing=!enabled;
    render();
  }
  function toggleMute(pid,world) {
    const values=world?blocks:muted;
    if (!values.has(pid) && values.size >= (world?80:20)) {
      note.textContent='Unblock someone before adding more blocks.';
      return;
    }
    if (values.has(pid)) values.delete(pid);
    else values.add(pid);
    if (world) store('blocks',JSON.stringify([...blocks]));
    if (!world) roster();
    const sent=publish();
    feed=feed.filter(m=>m.from!==pid && m.to!==pid);
    render();
    if (!sent) note.textContent='Local setting changed. Server update pending.';
  }
  function management() {
    options.replaceChildren();
    const row=(label,action)=>{
      const line=node('div');
      line.append(node('span',label),action);
      options.append(line);
    };
    row('Receive text chat',button(enabled?'Turn off':'Turn on',toggleEnabled));
    if (!enabled) return;
    for (const p of players) row(tag(p.name,p.id),button(muted.has(p.id)?'Unmute':'Mute',()=>toggleMute(p.id,false)));
    if (worldId) row('World chat',button('Leave',toggleWorld));
    for (const pid of blocks) row('World · '+pid.slice(0,5).toUpperCase(),button('Unblock',()=>toggleMute(pid,true)));
  }
  function visible(m) {
    return m.channel===channel && (channel!=='direct' || (m.from===id ? m.to : m.from)===target.value);
  }
  function badges() {
    const unread=feed.filter(m=>m.unread);
    trigger.classList.toggle('has-chat',!!unread.length);
    trigger.setAttribute('aria-label',unread.length?'Chat, '+unread.length+' unread':'Chat');
    for (const [mode,tab] of Object.entries(tabButtons)) {
      tab.classList.toggle('has-chat',unread.some(m=>m.channel===mode));
      tab.setAttribute('aria-pressed',String(mode===channel));
    }
    for (const item of target.options) {
      if (item.value) item.textContent=(unread.some(m=>m.channel==='direct' && m.from===item.value)?'● ':'')+item.dataset.name;
    }
  }
  function entry(m) {
    const line=node('div',null,'chat-line');
    const mine=m.from===id || m.from===worldId;
    const sender=node('strong',mine?'You':tag(m.name,m.from));
    sender.dir='auto';
    const text=node('span',m.text);
    text.dir='auto';
    line.append(sender,text);
    if (!mine) {
      const world=m.channel==='world';
      const action=button(world?'Block':'Mute',()=>toggleMute(m.from,world));
      action.setAttribute('aria-label',action.textContent+' '+tag(m.name,m.from));
      line.append(action);
    }
    body.append(line);
    m.unread=false;
  }
  function render() {
    if (!panel.open) return badges();
    settings.textContent=editing?'Back':'Manage';
    settings.disabled=!enabled;
    const direct=channel==='direct',world=channel==='world';
    const lock=editing || !enabled;
    options.hidden=!lock;
    tabs.hidden=body.hidden=lock;
    form.hidden=lock || (world && !worldId) || (direct && !target.value);
    details.hidden=lock || (!world && !direct);
    details.replaceChildren();
    body.replaceChildren();
    note.textContent='';
    if (lock) {
      management();
      note.textContent=enabled?'Mutes apply to match text. World blocks stay on this device.':'Text chat is off on this device.';
    } else {
      if (direct) details.append(target);
      if (world) details.append(node('span',worldId?'Public · '+worldId.slice(0,5).toUpperCase():'Public across matches'),button(worldId?'Leave':waiting?'Cancel':'Join World',toggleWorld));
      for (const item of feed) if (visible(item)) entry(item);
      if (!body.childElementCount) {
        const line=world && !worldId?'Anyone connected to World can see your callsign, public ID and messages. Keep personal details private.':
          direct && !target.value ? (players.length?'Choose a player to start a direct conversation.':'No other players connected.') :
          ({team:'Only teammates in this match can read team messages.',all:'Everyone in this match can read these messages.',direct:'Only the selected player receives this message.',world:'World is public across matches.'})[channel];
        body.append(node('p',line));
      }
      input.placeholder=world?'Public message':direct?'Direct message':channel==='all'?'Message this match':'Message team';
      if (!form.hidden) note.textContent=direct?'Only to '+target.selectedOptions[0]?.dataset.name:world?'Public across matches · 140 characters':channel==='all'?'Both teams · 140 characters':'Your team · 140 characters';
      body.scrollTop=body.scrollHeight;
    }
    badges();
  }
  form.onsubmit=(event)=>{
    event.preventDefault();
    const text=input.value.trim();
    if (!text || form.hidden || !enabled || !id) return;
    const data={type:'chat',channel,text};
    if (channel==='direct') {
      if (!target.value || muted.has(target.value) || !players.some(p=>p.id===target.value)) return;
      data.to=target.value;
    }
    if (!send(data)) {
      note.textContent='Connection busy. Try again.';
      return;
    }
    input.value='';
    note.textContent='Sending…';
  };
  function roster() {
    const previous=target.value;
    target.replaceChildren(new Option('Select player…',''));
    for (const p of players) {
      if (muted.has(p.id)) continue;
      const label=tag(p.name,p.id);
      const choice=new Option(label,p.id);
      choice.dataset.name=label;
      target.append(choice);
    }
    target.value=previous;
    if (target.selectedIndex<0) {
      target.value='';
      if (channel==='direct') input.value='';
    }
  }
  return {
    reset(pid) {
      id=pid;
      trigger.disabled=false;
      publish();
    },
    update(list) {
      const next=list.filter(p=>!p.bot && !p.disconnected && p.id!==id);
      if (next.length===players.length && next.every((p,i)=>p.id===players[i].id && p.name===players[i].name)) return;
      players=next;
      roster();
      render();
    },
    message(m) {
      if (!enabled || !id) return;
      if (m.type==='world') {
        if (m.enabled ? !waiting : !waiting && !worldId) return;
        endWorld();
        if (m.enabled) worldId=m.id;
        render();
        if (!m.enabled) note.textContent='World disconnected. Join again to reconnect.';
        return;
      }
      if (m.type==='chat-error') {
        note.textContent=m.message;
        return;
      }
      if (muted.has(m.from) || blocks.has(m.from) || (m.channel==='world' && !worldId)) return;
      if (m.channel==='direct' && m.from!==id && m.to!==id) return;
      m.unread=m.from!==id && m.from!==worldId;
      feed.push(m);
      if (feed.length>50) feed.shift();
      if (panel.open && !editing && visible(m)) {
        if (body.querySelector('p')) body.replaceChildren();
        const follow = body.scrollHeight-body.scrollTop-body.clientHeight<56 || !m.unread;
        entry(m);
        if (body.children.length>50) body.firstElementChild.remove();
        if (follow) body.scrollTop=body.scrollHeight;
        if (note.textContent==='Sending…') note.textContent='Sent';
      }
      badges();
    },
    stop(retry=false) {
      if (panel.open) panel.close();
      trigger.disabled=true;
      id=null;
      if (!retry) muted.clear();
      endWorld();
      feed=[];
      players=[];
      input.value='';
      channel='team';
      editing=false;
      roster();
      options.replaceChildren();
      body.replaceChildren();
      details.replaceChildren();
      note.textContent='';
      badges();
    },
  };
}
