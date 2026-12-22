// --- OYUN AYARLARI VE KAYIT (LOCALSTORAGE) ---
const defaultSettings = {
    controlType: 'arrows',
    sensitivity: 1.0,
    volume: 0.8,
    layout: 'default'
};

const defaultMod = {
    carIndex: 0,
    color: '#e63946',
    plate: '77 YLV 77',
    height: 0,
    exhaust: 'stock',
    audio: 'stock'
};

let settings = JSON.parse(localStorage.getItem('yl_settings')) || defaultSettings;
let carMod = JSON.parse(localStorage.getItem('yl_carMod')) || defaultMod;

// Mevcut araç listesi (İlerde yeni .glb ekleyebilirsin)
const carList = [
    { name: 'Araç 1 (car.glb)', file: 'car.glb' },
    { name: 'Araç 2 (Yedek - car.glb)', file: 'car.glb' }
];

// --- SES SİSTEMİ (akü.mp3, gaz.mp3, kesici.mp3) ---
const sfxAku = new Audio('akü.mp3');
const sfxGaz = new Audio('gaz.mp3');
const sfxKesici = new Audio('kesici.mp3');
sfxGaz.loop = true;

function updateVolume() {
    sfxAku.volume = settings.volume;
    sfxGaz.volume = settings.volume;
    sfxKesici.volume = settings.volume;
}
updateVolume();

// --- THREE.JS SAHNE KURULUMU ---
const container = document.getElementById('game-container');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87ceeb);
scene.fog = new THREE.Fog(0x87ceeb, 40, 220);

const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.1, 500);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
container.appendChild(renderer.domElement);

// Işıklar
const ambientLight = new THREE.AmbientLight(0xffffff, 0.7);
scene.add(ambientLight);
const dirLight = new THREE.DirectionalLight(0xffffff, 0.9);
dirLight.position.set(50, 80, 50);
dirLight.castShadow = true;
scene.add(dirLight);

// --- OYUN NESNELERİ VE DURUMLARI ---
let carModel = new THREE.Group();
let roadModel = null;
let playerModel = new THREE.Group(); // Karakter (idle.glb / walk.glb gelene kadar placeholder)
let playerMixer = null;
let idleAction = null, walkAction = null;

scene.add(carModel);
scene.add(playerModel);

// Karakter geçici görünümü (idle.glb ve walk.glb eklenene kadar)
const dummyGeo = new THREE.CapsuleGeometry ? new THREE.CapsuleGeometry(0.4, 1.0, 4, 8) : new THREE.BoxGeometry(0.6, 1.7, 0.4);
const dummyMat = new THREE.MeshStandardMaterial({ color: 0x00b4d8 });
const dummyPlayer = new THREE.Mesh(dummyGeo, dummyMat);
dummyPlayer.position.y = 0.9;
playerModel.add(dummyPlayer);
playerModel.visible = false;

// Fizik & Kontrol Değişkenleri
let isPlaying = false;
let isInCar = true;
let engineOn = false;
let speed = 0;
let carAngle = 0;
let playerAngle = 0;
let baseCarY = 0;

// Görünmez Bariyer Sınırları (City dışına düşmemek için)
const BOUNDARY_LIMIT = 95;

// Turbo Sistemi (20 sn aktif, 60 sn bekleme)
let turboActive = false;
let turboCooldown = false;
let turboTimer = 0;

// Tuş Durumları
const input = { left: false, right: false, gas: false, brake: false, kesici: false };

// --- MODEL YÜKLEME ---
const loader = new THREE.GLTFLoader();
let loadedCount = 0;
const totalToLoad = 2;

function checkLoadProgress() {
    loadedCount++;
    const pct = Math.min(100, Math.round((loadedCount / totalToLoad) * 100));
    document.getElementById('progress-fill').style.width = pct + '%';
    if (loadedCount >= totalToLoad) {
        setTimeout(() => {
            document.getElementById('loading-screen').classList.add('hidden');
            document.getElementById('main-menu').classList.remove('hidden');
            applyCarMod();
        }, 400);
    }
}

// road.glb yükle
loader.load('road.glb', (gltf) => {
    roadModel = gltf.scene;
    scene.add(roadModel);
    checkLoadProgress();
}, undefined, (err) => {
    console.warn('road.glb bulunamadı, geçici zemin oluşturuluyor.', err);
    const ground = new THREE.Mesh(
        new THREE.PlaneGeometry(200, 200),
        new THREE.MeshStandardMaterial({ color: 0x2c303a })
    );
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);
    checkLoadProgress();
});

// car.glb yükle
function loadCar(fileName) {
    while (carModel.children.length > 0) carModel.remove(carModel.children[0]);
    loader.load(fileName, (gltf) => {
        const mesh = gltf.scene;
        carModel.add(mesh);
        applyCarMod();
        if (loadedCount < totalToLoad) checkLoadProgress();
    }, undefined, (err) => {
        console.warn('car.glb bulunamadı, geçici araç oluşturuluyor.', err);
        const box = new THREE.Mesh(
            new THREE.BoxGeometry(2, 1, 4.2),
            new THREE.MeshStandardMaterial({ color: carMod.color })
        );
        box.position.y = 0.5;
        carModel.add(box);
        if (loadedCount < totalToLoad) checkLoadProgress();
    });
}
loadCar(carList[carMod.carIndex].file);

// İlerde idle.glb ve walk.glb eklendiğinde burası otomatik çalışacak
function loadCharacterGLB() {
    loader.load('idle.glb', (gltf) => {
        playerModel.remove(dummyPlayer);
        playerModel.add(gltf.scene);
        playerMixer = new THREE.AnimationMixer(gltf.scene);
        if (gltf.animations.length > 0) {
            idleAction = playerMixer.clipAction(gltf.animations[0]);
            idleAction.play();
        }
    }, undefined, () => { /* Henüz eklenmedi */ });

    loader.load('walk.glb', (gltf) => {
        if (playerMixer && gltf.animations.length > 0) {
            walkAction = playerMixer.clipAction(gltf.animations[0]);
        }
    }, undefined, () => { /* Henüz eklenmedi */ });
}
loadCharacterGLB();

// --- MODİFİYE UYGULAMA ---
function applyCarMod() {
    carModel.traverse((child) => {
        if (child.isMesh && child.material && child.material.color) {
            // Araç gövde rengini uygula
            child.material.color.set(carMod.color);
        }
    });
    // Basıklık / Alçaklık
    carModel.position.y = baseCarY + parseFloat(carMod.height);
    document.getElementById('hud-plate').innerText = carMod.plate;
}

// --- MENÜ ETKİLEŞİMLERİ ---
function showScreen(id) {
    document.querySelectorAll('.screen').forEach(s => s.classList.add('hidden'));
    document.getElementById('hud').classList.add('hidden');
    if (id === 'hud') {
        document.getElementById('hud').classList.remove('hidden');
        isPlaying = true;
    } else {
        document.getElementById(id).classList.remove('hidden');
        isPlaying = false;
    }
}

document.getElementById('btn-start').onclick = () => showScreen('hud');
document.getElementById('btn-pause').onclick = () => showScreen('main-menu');
document.getElementById('btn-garage').onclick = () => {
    document.getElementById('mod-color').value = carMod.color;
    document.getElementById('mod-plate').value = carMod.plate;
    document.getElementById('mod-height').value = carMod.height;
    document.getElementById('mod-exhaust').value = carMod.exhaust;
    document.getElementById('mod-audio').value = carMod.audio;
    document.getElementById('car-name').innerText = carList[carMod.carIndex].name;
    showScreen('garage-menu');
};
document.getElementById('btn-back-garage').onclick = () => showScreen('main-menu');
document.getElementById('btn-settings').onclick = () => {
    document.getElementById('set-control-type').value = settings.controlType;
    document.getElementById('set-sensitivity').value = settings.sensitivity;
    document.getElementById('val-sens').innerText = settings.sensitivity;
    document.getElementById('set-volume').value = settings.volume;
    document.getElementById('val-vol').innerText = '%' + Math.round(settings.volume * 100);
    document.getElementById('set-layout').value = settings.layout;
    showScreen('settings-menu');
};
document.getElementById('btn-back-settings').onclick = () => showScreen('main-menu');

// Araç Değiştirme Okları
document.getElementById('btn-prev-car').onclick = () => {
    carMod.carIndex = (carMod.carIndex - 1 + carList.length) % carList.length;
    document.getElementById('car-name').innerText = carList[carMod.carIndex].name;
    loadCar(carList[carMod.carIndex].file);
};
document.getElementById('btn-next-car').onclick = () => {
    carMod.carIndex = (carMod.carIndex + 1) % carList.length;
    document.getElementById('car-name').innerText = carList[carMod.carIndex].name;
    loadCar(carList[carMod.carIndex].file);
};

// Modifiye Kaydet
document.getElementById('btn-save-mod').onclick = () => {
    carMod.color = document.getElementById('mod-color').value;
    carMod.plate = document.getElementById('mod-plate').value || '77 YLV 77';
    carMod.height = parseFloat(document.getElementById('mod-height').value);
    carMod.exhaust = document.getElementById('mod-exhaust').value;
    carMod.audio = document.getElementById('mod-audio').value;
    localStorage.setItem('yl_carMod', JSON.stringify(carMod));
    applyCarMod();
    alert('Modifiye kaydedildi!');
};

// Ayarları Kaydet & Uygula
document.getElementById('set-sensitivity').oninput = (e) => {
    document.getElementById('val-sens').innerText = e.target.value;
};
document.getElementById('set-volume').oninput = (e) => {
    document.getElementById('val-vol').innerText = '%' + Math.round(e.target.value * 100);
};

function applySettings() {
    updateVolume();
    const arrowEl = document.getElementById('arrow-controls');
    const wheelEl = document.getElementById('wheel-control');
    if (settings.controlType === 'wheel') {
        arrowEl.classList.add('hidden');
        wheelEl.classList.remove('hidden');
    } else {
        arrowEl.classList.remove('hidden');
        wheelEl.classList.add('hidden');
    }
    const wrapper = document.getElementById('controls-wrapper');
    wrapper.className = settings.layout === 'flipped' ? 'controls-flipped' : 'controls-default';
}
applySettings();

document.getElementById('btn-save-settings').onclick = () => {
    settings.controlType = document.getElementById('set-control-type').value;
    settings.sensitivity = parseFloat(document.getElementById('set-sensitivity').value);
    settings.volume = parseFloat(document.getElementById('set-volume').value);
    settings.layout = document.getElementById('set-layout').value;
    localStorage.setItem('yl_settings', JSON.stringify(settings));
    applySettings();
    showScreen('main-menu');
};

// --- ARAÇ ÇALIŞTIRMA (akü.mp3) & İN / BİN ---
document.getElementById('btn-engine').onclick = () => {
    engineOn = !engineOn;
    if (engineOn) {
        sfxAku.currentTime = 0;
        sfxAku.play().catch(() => {});
        document.getElementById('btn-engine').innerText = '🛑 STOP';
    } else {
        sfxGaz.pause();
        document.getElementById('btn-engine').innerText = '🔑 MARŞ';
    }
};

document.getElementById('btn-exit-enter').onclick = () => {
    if (isInCar) {
        // Arabadan İn (Vice City stili)
        isInCar = false;
        speed = 0;
        playerModel.visible = true;
        playerModel.position.set(
            carModel.position.x + Math.cos(carAngle) * 2.5,
            0,
            carModel.position.z - Math.sin(carAngle) * 2.5
        );
        playerAngle = carAngle;
        document.getElementById('btn-exit-enter').innerText = '🚗 BİN';
    } else {
        // Arabaya Bin (Mesafe kontrolü)
        const dist = playerModel.position.distanceTo(carModel.position);
        if (dist < 6) {
            isInCar = true;
            playerModel.visible = false;
            document.getElementById('btn-exit-enter').innerText = '🚶 İN';
        } else {
            alert('Arabaya binmek için biraz daha yaklaş!');
        }
    }
};

// --- TURBO (20 sn aktif / 60 sn bekleme) ---
const turboBtn = document.getElementById('btn-turbo');
turboBtn.onclick = () => {
    if (turboActive || turboCooldown || !isInCar) return;
    turboActive = true;
    turboTimer = 20;
    turboBtn.className = 'spec-btn turbo-active';
    const interval = setInterval(() => {
        turboTimer--;
        turboBtn.innerText = `TURBO ${turboTimer}s`;
        if (turboTimer <= 0) {
            clearInterval(interval);
            turboActive = false;
            turboCooldown = true;
            let cd = 60;
            turboBtn.className = 'spec-btn turbo-cooldown';
            const cdInterval = setInterval(() => {
                cd--;
                turboBtn.innerText = `BEKLE ${cd}s`;
                if (cd <= 0) {
                    clearInterval(cdInterval);
                    turboCooldown = false;
                    turboBtn.className = 'spec-btn turbo-ready';
                    turboBtn.innerText = 'TURBO';
                }
            }, 1000);
        }
    }, 1000);
};

// --- BUTON & KLAVYE KONTROLLERİ ---
function bindBtn(id, key) {
    const el = document.getElementById(id);
    const start = (e) => { e.preventDefault(); input[key] = true; if (key === 'kesici') playKesici(); };
    const end = (e) => { e.preventDefault(); input[key] = false; };
    el.addEventListener('touchstart', start);
    el.addEventListener('touchend', end);
    el.addEventListener('mousedown', start);
    el.addEventListener('mouseup', end);
    el.addEventListener('mouseleave', end);
}
bindBtn('btn-left', 'left');
bindBtn('btn-right', 'right');
bindBtn('btn-gas', 'gas');
bindBtn('btn-brake', 'brake');
bindBtn('btn-kesici', 'kesici');

function playKesici() {
    sfxKesici.currentTime = 0;
    sfxKesici.play().catch(() => {});
}

// Masaüstü Klavye Desteği
window.addEventListener('keydown', (e) => {
    if (e.key === 'w' || e.key === 'ArrowUp') input.gas = true;
    if (e.key === 's' || e.key === 'ArrowDown') input.brake = true;
    if (e.key === 'a' || e.key === 'ArrowLeft') input.left = true;
    if (e.key === 'd' || e.key === 'ArrowRight') input.right = true;
    if (e.key === 'k') playKesici();
});
window.addEventListener('keyup', (e) => {
    if (e.key === 'w' || e.key === 'ArrowUp') input.gas = false;
    if (e.key === 's' || e.key === 'ArrowDown') input.brake = false;
    if (e.key === 'a' || e.key === 'ArrowLeft') input.left = false;
    if (e.key === 'd' || e.key === 'ArrowRight') input.right = false;
});

// --- ANA OYUN DÖNGÜSÜ ---
const clock = new THREE.Clock();

function animate() {
    requestAnimationFrame(animate);
    const dt = clock.getDelta();
    if (playerMixer) playerMixer.update(dt);

    if (isPlaying) {
        if (isInCar) {
            // Araç Hareketi
            const maxSpeed = turboActive ? 1.4 : 0.75;
            if (engineOn && input.gas) {
                speed = Math.min(maxSpeed, speed + (turboActive ? 0.03 : 0.015));
                if (sfxGaz.paused) sfxGaz.play().catch(() => {});
            } else if (input.brake) {
                speed = Math.max(-0.3, speed - 0.025);
            } else {
                speed *= 0.96;
                if (Math.abs(speed) < 0.05 && !sfxGaz.paused) sfxGaz.pause();
            }

            if (Math.abs(speed) > 0.01) {
                const steerPower = 0.035 * settings.sensitivity * (speed > 0 ? 1 : -1);
                if (input.left) carAngle += steerPower;
                if (input.right) carAngle -= steerPower;
            }

            carModel.position.x += Math.sin(carAngle) * speed;
            carModel.position.z += Math.cos(carAngle) * speed;
            carModel.rotation.y = carAngle;

            // Görünmez Bariyer Kontrolü (Düşmeyi engeller)
            carModel.position.x = Math.max(-BOUNDARY_LIMIT, Math.min(BOUNDARY_LIMIT, carModel.position.x));
            carModel.position.z = Math.max(-BOUNDARY_LIMIT, Math.min(BOUNDARY_LIMIT, carModel.position.z));

            // 3. Şahıs Kamera (Vice City Araba Takibi)
            const camX = carModel.position.x - Math.sin(carAngle) * 10;
            const camZ = carModel.position.z - Math.cos(carAngle) * 10;
            camera.position.lerp(new THREE.Vector3(camX, carModel.position.y + 4.5, camZ), 0.1);
            camera.lookAt(carModel.position.x, carModel.position.y + 1, carModel.position.z);

            document.getElementById('speed-val').innerText = Math.round(Math.abs(speed) * 160);
        } else {
            // Karakter Hareketi (Yürüyüş)
            const walkSpeed = 0.18;
            if (input.left) playerAngle += 0.05 * settings.sensitivity;
            if (input.right) playerAngle -= 0.05 * settings.sensitivity;

            if (input.gas) {
                playerModel.position.x += Math.sin(playerAngle) * walkSpeed;
                playerModel.position.z += Math.cos(playerAngle) * walkSpeed;
                if (walkAction && idleAction) { idleAction.stop(); walkAction.play(); }
            } else if (input.brake) {
                playerModel.position.x -= Math.sin(playerAngle) * walkSpeed * 0.6;
                playerModel.position.z -= Math.cos(playerAngle) * walkSpeed * 0.6;
            } else {
                if (idleAction && walkAction) { walkAction.stop(); idleAction.play(); }
            }
            playerModel.rotation.y = playerAngle;

            // Görünmez Bariyer (Karakter için de)
            playerModel.position.x = Math.max(-BOUNDARY_LIMIT, Math.min(BOUNDARY_LIMIT, playerModel.position.x));
            playerModel.position.z = Math.max(-BOUNDARY_LIMIT, Math.min(BOUNDARY_LIMIT, playerModel.position.z));

            // Vice City 3. Şahıs Karakter Kamerası
            const camX = playerModel.position.x - Math.sin(playerAngle) * 6;
            const camZ = playerModel.position.z - Math.cos(playerAngle) * 6;
            camera.position.lerp(new THREE.Vector3(camX, playerModel.position.y + 3.2, camZ), 0.1);
            camera.lookAt(playerModel.position.x, playerModel.position.y + 1.4, playerModel.position.z);
        }
    } else {
        // Menüde Araba Etrafında Yavaşça Dönen Sinematik Kamera
        const t = Date.now() * 0.0004;
        camera.position.set(
            carModel.position.x + Math.sin(t) * 9,
            carModel.position.y + 3.5,
            carModel.position.z + Math.cos(t) * 9
        );
        camera.lookAt(carModel.position.x, carModel.position.y + 0.8, carModel.position.z);
    }

    renderer.render(scene, camera);
}
animate();

window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});
