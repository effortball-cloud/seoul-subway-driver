// 앱 설치, 오프라인 저장, 옛 주소에서 옮겨 오기. 설치 알림이 게임보다 먼저 올 수 있어 게임과 따로 먼저 읽는다
{
  const NEW = 'https://seoul-driver.hwarang-app.workers.dev/', $ = id => document.getElementById(id);
  if (location.hostname.endsWith('.github.io')) {  // 옛 주소: 이 기기의 점수를 들고 새 주소로 간다
    const old = {}; try { for (const k of Object.keys(localStorage)) if (/^subway\.(best|today)\./.test(k)) old[k] = +localStorage[k]; } catch { /* 저장이 막혀 있다 */ }
    location.replace(NEW + (Object.keys(old).length ? '?mv=' + encodeURIComponent(JSON.stringify(old)) : '') + location.hash);
  }
  const mv = new URLSearchParams(location.search).get('mv');
  if (mv) {
    try { for (const [k, v] of Object.entries(JSON.parse(mv))) if (/^subway\.(best|today)\.[\w.]{1,30}$/.test(k) && Number.isSafeInteger(v) && v >= 0 && localStorage[k] == null) localStorage[k] = v; } catch { /* 못 옮겨도 게임은 된다 */ }
    history.replaceState(null, '', location.pathname + location.hash);
  }

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(e => console.warn('오프라인 저장을 못 켰습니다', e));
    // 처음 온 날은 저장이 켜지기 전에 받은 파일이 빠진다. 켜지는 순간 그것들을 한 번 더 불러 저장한다
    if (!navigator.serviceWorker.controller) navigator.serviceWorker.addEventListener('controllerchange', () => { for (const u of new Set(['./', ...performance.getEntriesByType('resource').map(r => r.name).filter(u => u.startsWith(location.origin))])) fetch(u).catch(() => {}); }, { once: true });
  }

  const ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1), android = /Android/.test(ua);
  const inApp = /KAKAOTALK|NAVER\(|Instagram|FBAN|FBAV|Line\//.test(ua), installed = navigator.standalone || matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;
  let ask;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); ask = e; });
  addEventListener('appinstalled', () => { ask = null; $('bInstall').hidden = $('setup').hidden = true; navigator.storage?.persist?.(); });
  if (installed) navigator.storage?.persist?.();  // 설치한 앱의 기록을 브라우저가 비우지 않게 청한다
  addEventListener('DOMContentLoaded', () => {
    $('bInstall').hidden = installed;
    $('bInstall').onclick = async () => {
      if (ask) { const e = ask; ask = null; e.prompt(); return; }
      const [why, steps] = inApp ? ['지금 보는 앱 안에서는 설치할 수 없습니다.', [`${ios ? '사파리' : '크롬'}에서 이 주소를 엽니다.`, '첫 화면의 앱 설치를 다시 누릅니다.']]
        : ios ? ['아이폰과 아이패드는 홈 화면에 추가하면 앱처럼 열립니다.', ['브라우저의 공유 버튼을 누릅니다. 안 보이면 점 세 개(···)를 먼저 누릅니다.', '목록에서 "홈 화면에 추가"를 누릅니다.', '오른쪽 위 "추가"를 누릅니다.']]
        : android ? ['브라우저 메뉴에서 설치할 수 있습니다.', ['오른쪽 위나 아래의 메뉴를 누릅니다.', '"앱 설치" 또는 "홈 화면에 추가"를 누릅니다.']]
        : ['크롬이나 엣지에서 설치할 수 있습니다.', ['주소창 오른쪽의 설치 아이콘을 누릅니다.', '폰에서는 이 주소를 열고 앱 설치를 누릅니다.']];
      $('setupWhy').textContent = why; $('steps').replaceChildren(...steps.map(t => Object.assign(document.createElement('li'), { textContent: t })));
      $('setupGo').textContent = inApp && (android || /KAKAOTALK/.test(ua)) ? '브라우저로 열기' : '주소 복사'; $('setup').hidden = false;
    };
    $('setupGo').onclick = async e => {
      const url = location.origin + location.pathname;
      if (inApp && /KAKAOTALK/.test(ua)) location.href = 'kakaotalk://web/openExternal?url=' + encodeURIComponent(url);
      else if (inApp && android) location.href = `intent://${url.replace(/^https?:\/\//, '')}#Intent;scheme=https;package=com.android.chrome;end`;
      else try { await navigator.clipboard.writeText(url); e.target.textContent = '주소를 복사했습니다'; } catch { prompt('이 주소를 복사하세요', url); }
    };
  });
}
