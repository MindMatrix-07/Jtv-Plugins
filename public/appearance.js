// Browser-local appearance only. No account or channel data is stored here.
(() => {
  const key = 'jtv-appearance';
  const fallback = { mode: 'dark', accent: '#828fff' };
  function valid(value) {
    return {mode: value?.mode === 'light' ? 'light' : 'dark',
      accent: /^#[0-9a-f]{6}$/i.test(value?.accent || '') ? value.accent : fallback.accent};
  }
  function read() { try { return valid(JSON.parse(localStorage.getItem(key))); } catch { return {...fallback}; } }
  function apply(value) {
    const root = document.documentElement;
    root.dataset.mode = value.mode;
    document.querySelector('link[href="/theme-linear.css"]').disabled = value.mode === 'light';
    const rgb = value.accent.slice(1).match(/../g).map(c => parseInt(c,16)/255)
      .map(c => c <= .04045 ? c/12.92 : ((c+.055)/1.055)**2.4);
    const luminance = .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
    root.style.setProperty('--chosen-accent',value.accent);
    root.style.setProperty('--accent-on',luminance > .179 ? '#111318' : '#ffffff');
  }
  let current = read();
  apply(current);
  window.addEventListener('storage',e => { if(e.key === key) { current=read(); apply(current); } });
  document.addEventListener('DOMContentLoaded',() => {
    if(/^\/admin(?:\/|$)/.test(location.pathname)) {
      document.querySelectorAll('a[href="/settings"]').forEach(a=>a.href='/settings?from=admin');
    }
    const form = document.querySelector('#appearance-form');
    if(!form) return;
    const mode = form.elements.mode, accent = form.elements.accent;
    const status = document.querySelector('#appearance-status');
    function sync() {
      mode.value=current.mode; accent.value=current.accent;
      document.querySelector('#accent-value').textContent=current.accent.toUpperCase();
      document.querySelectorAll('[data-accent]').forEach(b => b.setAttribute('aria-pressed',String(b.dataset.accent.toLowerCase()===current.accent.toLowerCase())));
    }
    function save() {
      current=valid({mode:mode.value,accent:accent.value}); apply(current); sync();
      try { localStorage.setItem(key,JSON.stringify(current)); status.textContent='Saved in this browser.'; }
      catch { status.textContent='Applied for this page. Browser storage is unavailable.'; }
    }
    form.addEventListener('submit',e=>e.preventDefault());
    mode.addEventListener('change',save); accent.addEventListener('input',save);
    document.querySelectorAll('[data-accent]').forEach(b => b.addEventListener('click',()=>{accent.value=b.dataset.accent;save();}));
    document.querySelector('#restore-light').addEventListener('click',()=>{mode.value='light';accent.value='#f0a12e';save();});
    document.querySelector('#restore-dark').addEventListener('click',()=>{mode.value='dark';accent.value='#828fff';save();});
    const back=document.querySelector('#settings-back');
    back.href=new URLSearchParams(location.search).get('from')==='admin'?'/admin':'/';
    window.addEventListener('storage',e=>{if(e.key===key)sync();});
    sync();
  });
})();
