<!DOCTYPE html>
<html lang="tr">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover" />
<meta name="apple-mobile-web-app-capable" content="yes" />
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
<meta name="format-detection" content="telephone=no" />
<title>FPS Arena</title>
<style>
  *{margin:0;padding:0;box-sizing:border-box;-webkit-tap-highlight-color:transparent}
  html,body{width:100%;height:100%;overflow:hidden;background:#000;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;overscroll-behavior:none}
  #app{position:fixed;inset:0;width:100vw;height:100dvh;overflow:hidden}
  #game-canvas{position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none}
  .hidden{display:none!important}
  #error-banner{position:fixed;top:calc(env(safe-area-inset-top,0px) + 8px);left:8px;right:8px;z-index:9999;background:rgba(200,30,30,.95);color:#fff;padding:10px 14px;border-radius:10px;font-size:12px;display:flex;align-items:center;justify-content:space-between;gap:10px}
  #error-banner button{background:rgba(255,255,255,.2);border:none;color:#fff;width:28px;height:28px;border-radius:8px;font-size:18px}
  #debug-panel{position:fixed;top:calc(env(safe-area-inset-top,0px) + 64px);left:8px;z-index:8000;max-width:46vw;max-height:40vh;overflow:auto;background:rgba(0,0,0,.75);color:#7CFC00;font-family:ui-monospace,Menlo,monospace;font-size:10px;padding:8px;border-radius:8px;white-space:pre-wrap;pointer-events:none}
  #hud{position:absolute;inset:0;pointer-events:none;z-index:100}
  #scoreboard{position:absolute;top:calc(env(safe-area-inset-top,0px) + 8px);left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:8px;background:rgba(12,15,24,.82);border:1px solid rgba(255,255,255,.16);padding:5px 14px;border-radius:12px;color:#fff;font-weight:900;font-size:13px;backdrop-filter:blur(6px)}
  .sb-blue{color:#4da6ff}.sb-red{color:#ff5252}.sb-target{color:#ffcc00;font-size:11px}
  #hud-top-left{position:absolute;top:calc(env(safe-area-inset-top,0px) + 10px);left:calc(env(safe-area-inset-left,0px) + 10px);display:flex;flex-direction:column;gap:6px}
  .hud-chip{background:rgba(0,0,0,.55);color:#fff;padding:5px 10px;border-radius:8px;font-size:12px;font-weight:700;display:flex;gap:6px;align-items:center}
  .hud-label{color:#ffcc00;font-size:10px}
  #hud-top-right{position:absolute;top:calc(env(safe-area-inset-top,0px) + 10px);right:calc(env(safe-area-inset-right,0px) + 10px);text-align:right;color:#fff}
  #weapon-name,#ammo{background:rgba(0,0,0,.5);padding:4px 10px;border-radius:8px;display:inline-block;font-weight:900}
  #weapon-name{font-size:13px}#ammo{font-size:20px;margin-top:4px}#ammo-max{color:#aaa;font-size:15px}
  #hit-marker{position:absolute;left:50%;top:50%;width:28px;height:28px;transform:translate(-50%,-50%) scale(1);opacity:0;pointer-events:none;transition:opacity .12s,transform .12s}
  #hit-marker::before,#hit-marker::after{content:"";position:absolute;left:50%;top:50%;width:28px;height:2px;background:#ff2d2d;transform:translate(-50%,-50%) rotate(45deg)}
  #hit-marker::after{transform:translate(-50%,-50%) rotate(-45deg)}
  #hit-marker.active{opacity:1;transform:translate(-50%,-50%) scale(1.25)}
  #damage-flash{position:absolute;inset:0;pointer-events:none;opacity:0;background:radial-gradient(circle,transparent 50%,rgba(220,15,15,.72) 100%);transition:opacity .12s}
  #kill-feed{position:absolute;top:calc(env(safe-area-inset-top,0px) + 46px);right:12px;display:flex;flex-direction:column;gap:4px;font-size:11px;font-weight:700;color:#fff}
  .kf-item{background:rgba(0,0,0,.6);padding:3px 8px;border-radius:6px}
  #crosshair{position:absolute;left:50%;top:50%;width:40px;height:40px;transform:translate(-50%,-50%);pointer-events:none}
  .ch-dot{position:absolute;left:50%;top:50%;width:4px;height:4px;background:#fff;border-radius:50%;transform:translate(-50%,-50%)}
  .ch-line{position:absolute;background:rgba(255,255,255,.88)}
  .ch-top{left:50%;top:0;width:2px;height:10px;transform:translateX(-50%)}.ch-bottom{left:50%;bottom:0;width:2px;height:10px;transform:translateX(-50%)}
  .ch-left{top:50%;left:0;height:2px;width:10px;transform:translateY(-50%)}.ch-right{top:50%;right:0;height:2px;width:10px;transform:translateY(-50%)}
  #joystick-zone{position:absolute;left:calc(env(safe-area-inset-left,0px) + 20px);bottom:calc(env(safe-area-inset-bottom,0px) + 24px);width:140px;height:140px;pointer-events:auto;touch-action:none}
  #joystick-base{position:absolute;inset:0;border-radius:50%;background:rgba(255,255,255,.08);border:2px solid rgba(255,255,255,.25)}
  #joystick-knob{position:absolute;left:50%;top:50%;width:56px;height:56px;margin-left:-28px;margin-top:-28px;border-radius:50%;background:rgba(255,255,255,.35);border:2px solid rgba(255,255,255,.6)}
  #camera-zone{position:absolute;right:0;top:0;width:55%;height:100%;pointer-events:auto;touch-action:none}
  #action-buttons{position:absolute;inset:0;pointer-events:none}
  .act-btn{position:absolute;pointer-events:auto;touch-action:none;width:68px;height:68px;border-radius:50%;border:2px solid rgba(255,255,255,.45);background:rgba(255,255,255,.18);color:#fff;font-size:11px;font-weight:800;display:flex;align-items:center;justify-content:center;text-align:center;opacity:.85;z-index:200}
  .act-btn.edit-mode{border:2px dashed #ffcc00;box-shadow:0 0 12px rgba(255,204,0,.6)}
  #btn-fire{right:20px;bottom:calc(env(safe-area-inset-bottom,0px) + 110px);width:84px;height:84px;font-size:13px}
  #btn-ads{right:118px;bottom:calc(env(safe-area-inset-bottom,0px) + 170px)}
  #btn-reload{right:20px;bottom:calc(env(safe-area-inset-bottom,0px) + 24px)}
  #btn-jump{right:118px;bottom:calc(env(safe-area-inset-bottom,0px) + 70px)}
  #btn-bag{left:calc(env(safe-area-inset-left,0px) + 20px);top:calc(env(safe-area-inset-top,0px) + 84px)}
  #btn-settings{left:calc(env(safe-area-inset-left,0px) + 20px);top:calc(env(safe-area-inset-top,0px) + 162px)}
  #btn-lobby{left:calc(env(safe-area-inset-left,0px) + 20px);top:calc(env(safe-area-inset-top,0px) + 240px);width:54px;height:54px;font-size:10px}
  .panel{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:min(92vw,440px);max-height:86dvh;background:rgba(14,17,26,.96);border:1px solid rgba(255,255,255,.15);border-radius:16px;color:#fff;pointer-events:auto;z-index:500;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.85)}
  .panel-header{display:flex;align-items:center;justify-content:space-between;padding:12px 16px;font-weight:900;font-size:14px;background:rgba(255,255,255,.06);border-bottom:1px solid rgba(255,255,255,.1)}
  .panel-header button{background:rgba(255,255,255,.16);border:none;color:#fff;padding:6px 12px;border-radius:8px;font-size:12px;font-weight:800}
  .panel-body{padding:14px;display:flex;flex-direction:column;gap:11px;overflow-y:auto}
  .row{display:flex;flex-direction:column;gap:5px;font-size:12px}
  .row label{color:#cbd5e1;font-weight:700}
  .row input[type="range"],.row input[type="text"],.row input[type="number"],.row select{width:100%;accent-color:#ffcc00;background:rgba(255,255,255,.1);color:#fff;border:1px solid rgba(255,255,255,.2);border-radius:8px;padding:8px 10px;font-size:13px}
  .row button{background:rgba(255,255,255,.15);border:none;color:#fff;padding:10px;border-radius:8px;font-size:12px;font-weight:800}
  .team-row,.btn-row{display:flex;gap:8px}
  .team-btn{flex:1;padding:10px;border-radius:10px;border:2px solid transparent;font-weight:900;color:#fff}
  .team-btn.blue{background:rgba(30,115,255,.35);border-color:#4da6ff}
  .team-btn.red{background:rgba(220,45,45,.35);border-color:#ff5252}
  .team-btn.active{box-shadow:0 0 0 2px #ffcc00}
  #btn-create-room{flex:1;background:#22c55e;color:#000;border:none;padding:11px;border-radius:10px;font-weight:900}
  #btn-join-room{flex:1;background:#3b82f6;color:#fff;border:none;padding:11px;border-radius:10px;font-weight:900}
  #btn-start-match{width:100%;background:#ffcc00;color:#000;border:none;padding:12px;border-radius:10px;font-weight:900;font-size:14px}
  #btn-start-match:disabled{opacity:.45;cursor:not-allowed}
  #room-status{font-size:12px;color:#7CFC00;background:rgba(0,0,0,.45);padding:8px 10px;border-radius:8px}
  #bag-items{padding:12px;display:flex;flex-direction:column;gap:8px;overflow-y:auto;flex:1}
  .bag-item{display:flex;align-items:center;justify-content:space-between;padding:10px 14px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.1);border-radius:10px;font-size:13px}
  .bag-item.equipped{border-color:#ffcc00;background:rgba(255,204,0,.12)}
  .bag-item button{background:#ffcc00;border:none;color:#000;padding:6px 14px;border-radius:8px;font-size:12px;font-weight:800}
  .bag-footer{padding:12px;border-top:1px solid rgba(255,255,255,.1)}
  .bag-footer button{width:100%;background:rgba(200,40,40,.85);border:none;color:#fff;padding:12px;border-radius:10px;font-size:13px;font-weight:800}
  #match-end-banner{position:fixed;inset:0;z-index:9000;background:rgba(0,0,0,.85);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;color:#fff}
  #match-end-banner h2{font-size:28px;color:#ffcc00}
  #match-end-banner button{padding:12px 24px;border-radius:10px;border:none;background:#22c55e;color:#000;font-weight:900}
  #rotate-hint{position:fixed;inset:0;z-index:9500;background:rgba(10,12,18,.94);color:#fff;display:none;align-items:center;justify-content:center;flex-direction:column;gap:12px;text-align:center;padding:24px}
  @media (orientation: portrait) { #rotate-hint{display:flex} }
</style>
<script type="importmap">
{
  "imports": {
    "three": "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js",
    "three/addons/": "https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/"
  }
}
</script>
<script src="https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js"></script>
</head>
<body>
<div id="app">
  <canvas id="game-canvas"></canvas>
  <div id="rotate-hint"><strong>Yatay Modda Oyna</strong><span>Telefonu yatay çevir.</span></div>
  <div id="error-banner" class="hidden"><span id="error-text">Hata</span><button id="error-close">×</button></div>
  <div id="debug-panel" class="hidden"></div>
  <div id="hud">
    <div id="scoreboard">
      <span class="sb-blue">MAVİ <span id="score-blue">0</span></span>
      <span>-</span>
      <span class="sb-red"><span id="score-red">0</span> KIRMIZI</span>
      <span class="sb-target">/ <span id="score-target">10</span></span>
    </div>
    <div id="hud-top-left">
      <div class="hud-chip"><span class="hud-label">HP</span><span id="hp-val">100</span></div>
      <div class="hud-chip"><span class="hud-label">SKOR</span><span id="score-val">0</span></div>
    </div>
    <div id="hud-top-right">
      <div id="weapon-name">Glock 19</div>
      <div id="ammo"><span id="ammo-cur">12</span>/<span id="ammo-max">12</span></div>
    </div>
    <div id="kill-feed"></div>
    <div id="hit-marker"></div>
    <div id="damage-flash"></div>
    <div id="crosshair">
      <div class="ch-dot"></div>
      <div class="ch-line ch-top"></div><div class="ch-line ch-bottom"></div>
      <div class="ch-line ch-left"></div><div class="ch-line ch-right"></div>
    </div>
    <div id="joystick-zone"><div id="joystick-base"><div id="joystick-knob"></div></div></div>
    <div id="camera-zone"></div>
    <div id="action-buttons">
      <button class="act-btn" id="btn-fire" data-btn="fire">ATEŞ</button>
      <button class="act-btn" id="btn-ads" data-btn="ads">ADS</button>
      <button class="act-btn" id="btn-reload" data-btn="reload">ŞARJÖR</button>
      <button class="act-btn" id="btn-jump" data-btn="jump">ZIPLA</button>
      <button class="act-btn" id="btn-bag" data-btn="bag">ÇANTA</button>
      <button class="act-btn" id="btn-settings" data-btn="settings">AYAR</button>
      <button class="act-btn" id="btn-lobby" data-btn="lobby">ODA</button>
    </div>

    <div id="lobby-panel" class="panel">
      <div class="panel-header"><span>FPS ARENA — ONLİNE LOBİ</span><button id="lobby-open-settings">AYARLAR</button></div>
      <div class="panel-body">
        <div class="row"><label>Oyuncu Adı</label><input type="text" id="lobby-player-name" maxlength="16" placeholder="Oyuncu" /></div>
        <div class="row">
          <label>Takım Seç</label>
          <div class="team-row">
            <button class="team-btn blue active" id="pick-blue">MAVİ</button>
            <button class="team-btn red" id="pick-red">KIRMIZI</button>
          </div>
        </div>
        <div class="row"><label>Bitiş Skoru (Sadece Host)</label><input type="number" id="lobby-target-score" min="3" max="50" value="10" /></div>
        <div class="row"><label>Oda Kodu</label><input type="text" id="lobby-room-code" placeholder="Örn: YALOVA1" maxlength="12" /></div>
        <div class="btn-row">
          <button id="btn-create-room">ODA KUR</button>
          <button id="btn-join-room">KATIL</button>
        </div>
        <div id="room-status">Oda kur veya kodla katıl. Maçı sadece oda kuran başlatır.</div>
        <button id="btn-start-match">MAÇI BAŞLAT</button>
      </div>
    </div>

    <div id="bag-panel" class="panel hidden">
      <div class="panel-header"><span>ÇANTA</span><button id="bag-close">KAPAT</button></div>
      <div id="bag-items"></div>
      <div class="bag-footer"><button id="bag-drop">YERE BIRAK</button></div>
    </div>

    <div id="settings-panel" class="panel hidden">
      <div class="panel-header"><span>AYARLAR</span><button id="settings-close">KAPAT</button></div>
      <div class="panel-body">
        <div class="row"><label>Buton Düzenleme Modu</label><button id="set-edit-buttons">BUTON DÜZENLE: KAPALI</button></div>
        <div class="row"><label>Grafik Kalitesi</label>
          <select id="set-quality">
            <option value="low">Düşük</option>
            <option value="medium" selected>Orta</option>
            <option value="high">Yüksek</option>
          </select>
        </div>
        <div class="row"><label>Hava / Saat</label>
          <select id="set-weather">
            <option value="clear" selected>Açık Hava</option>
            <option value="morning">Sabah</option>
            <option value="evening">Akşam</option>
            <option value="rain">Yağmurlu</option>
            <option value="snow">Karlı</option>
          </select>
        </div>
        <div class="row"><label>Buton Büyüklüğü</label><input type="range" id="set-btn-scale" min="0.65" max="1.45" step="0.05" value="1" /></div>
        <div class="row"><label>Buton Şeffaflığı</label><input type="range" id="set-opacity" min="0.2" max="1" step="0.05" value="0.85" /></div>
        <div class="row"><label>Hassasiyet</label><input type="range" id="set-sens" min="0.2" max="3" step="0.05" value="1" /></div>
        <div class="row"><label>Ses Seviyesi</label><input type="range" id="set-volume" min="0" max="1" step="0.05" value="0.8" /></div>
        <div class="btn-row">
          <button id="set-reset-buttons" style="flex:1">BUTONLARI SIFIRLA</button>
          <button id="set-toggle-debug" style="flex:1">DEBUG PANEL</button>
        </div>
      </div>
    </div>

    <div id="match-end-banner" class="hidden">
      <h2 id="match-winner-text">MAVİ KAZANDI</h2>
      <button id="btn-rematch">YENİ MAÇ</button>
    </div>
  </div>
</div>
<script type="module">
  try { localStorage.removeItem('fps_button_positions'); } catch (e) {}
  const ver = new URLSearchParams(location.search).get('v') || 'direct';
  import(`./main.js?v=${encodeURIComponent(ver)}`).catch((err) => {
    const b = document.getElementById('error-banner'), t = document.getElementById('error-text');
    if (b && t) { b.classList.remove('hidden'); t.textContent = 'main.js yüklenemedi: ' + (err?.message || err); }
  });
</script>
</body>
</html>
