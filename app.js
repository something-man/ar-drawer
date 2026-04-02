const videoElement = document.querySelector('.input_video');
const canvasElement = document.querySelector('.output_canvas');
const canvasCtx = canvasElement.getContext('2d');
const handCanvas = document.querySelector('.hand_canvas');
const handCtx = handCanvas.getContext('2d');
const loadingIndicator = document.getElementById('loading');

// UI Elements
const colorBtns = document.querySelectorAll('.color-btn');
const thicknessSlider = document.getElementById('thickness-slider');
const glowSlider = document.getElementById('glow-slider');
const valThickness = document.getElementById('val-thickness');
const valGlow = document.getElementById('val-glow');
const undoBtn = document.getElementById('undo-btn');
const saveBtn = document.getElementById('save-btn');
const statusPill = document.getElementById('status-pill');
const statusIcon = document.getElementById('status-icon');
const statusText = document.getElementById('status-text');

// State
let isDrawing = false;
let previousPoint = null;
let currentColor = '#ff00ff';
let penWidth = 10;
let glowLevel = 50;
let thumbHoldStartTime = 0;
let undoStack = [];
let strokeStarted = false;
let isClearing = false;
let particles = [];

function spawnParticles(x, y, color) {
    if (Math.random() > 0.7) return; // Don't spawn too many
    for (let i = 0; i < 2; i++) {
        particles.push({
            x: x + (Math.random() - 0.5) * 15,
            y: y + (Math.random() - 0.5) * 15,
            vx: (Math.random() - 0.5) * 3,
            vy: (Math.random() - 0.5) * 3 - 2,
            life: 1.0,
            color: color,
            size: Math.random() * 2 + 1.5
        });
    }
}

function updateAndDrawParticles(ctx) {
    for (let i = particles.length - 1; i >= 0; i--) {
        let p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.life -= 0.04;
        
        if (p.life <= 0) {
            particles.splice(i, 1);
        } else {
            ctx.globalAlpha = p.life;
            ctx.fillStyle = p.color;
            ctx.shadowBlur = 10;
            ctx.shadowColor = p.color;
            
            ctx.beginPath();
            const cx = p.x;
            const cy = p.y;
            const spikes = 4;
            const outerRadius = p.size * 2.5;
            const innerRadius = p.size;
            let rot = Math.PI / 2 * 3;
            let step = Math.PI / spikes;
            
            ctx.moveTo(cx, cy - outerRadius);
            for(let j = 0; j < spikes; j++) {
                ctx.lineTo(cx + Math.cos(rot) * outerRadius, cy + Math.sin(rot) * outerRadius);
                rot += step;
                ctx.lineTo(cx + Math.cos(rot) * innerRadius, cy + Math.sin(rot) * innerRadius);
                rot += step;
            }
            ctx.lineTo(cx, cy - outerRadius);
            ctx.closePath();
            ctx.fill();
            
            ctx.globalAlpha = 1.0;
            ctx.shadowBlur = 0;
        }
    }
}

// Setup Canvases
function setupCanvases() {
    canvasElement.width = videoElement.videoWidth || 1280;
    canvasElement.height = videoElement.videoHeight || 720;
    handCanvas.width = canvasElement.width;
    handCanvas.height = canvasElement.height;
    
    // Save empty state
    saveState();
}

videoElement.addEventListener('loadedmetadata', setupCanvases);
window.addEventListener('resize', setupCanvases);

// Undo Logic
function saveState() {
    undoStack.push(canvasElement.toDataURL());
    // Limit stack to 20
    if (undoStack.length > 20) undoStack.shift();
}

function undo() {
    if (undoStack.length > 1) { // Keep at least the empty canvas
        undoStack.pop(); // Remove current state
        const prevImage = new Image();
        prevImage.src = undoStack[undoStack.length - 1];
        prevImage.onload = () => {
            canvasCtx.clearRect(0, 0, canvasElement.width, canvasElement.height);
            canvasCtx.drawImage(prevImage, 0, 0);
        };
    } else if (undoStack.length === 1) {
        canvasCtx.clearRect(0, 0, canvasElement.width, canvasElement.height);
    }
}

function setActionState(state) {
    if (state === 'DRAWING') {
        statusPill.classList.add('drawing');
        statusIcon.innerText = '👇';
        statusText.innerText = 'DRAWING';
    } else if (state === 'WIPING') {
        statusPill.classList.add('drawing');
        statusIcon.innerText = '👍';
        statusText.innerText = 'WIPING SCREEN';
    } else {
        statusPill.classList.remove('drawing');
        statusIcon.innerText = '✌️';
        statusText.innerText = 'HOVERING';
    }
}

function animateAndClearCanvas() {
    if (isClearing) return;
    isClearing = true;
    
    canvasElement.classList.add('canvas-wipe-animation');
    
    // Clear halfway through the animation
    setTimeout(() => {
        saveState();
        canvasCtx.clearRect(0, 0, canvasElement.width, canvasElement.height);
    }, 300);
    
    setTimeout(() => {
        canvasElement.classList.remove('canvas-wipe-animation');
        isClearing = false;
        
        // Reset timer just in case
        thumbHoldStartTime = 0;
    }, 600);
}

// MediaPipe Results
function onResults(results) {
    if (loadingIndicator.style.display !== 'none') {
        loadingIndicator.style.display = 'none';
        if (canvasElement.width === 0) setupCanvases();
    }

    // Clear hand tracking canvas ONLY
    handCtx.clearRect(0, 0, handCanvas.width, handCanvas.height);
    
    // Update and draw sparkles
    updateAndDrawParticles(handCtx);

    if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
        const landmarks = results.multiHandLandmarks[0];

        // Draw connections and dots on the hand canvas
        drawConnectors(handCtx, landmarks, HAND_CONNECTIONS, {color: '#ffffff', lineWidth: 1});
        drawLandmarks(handCtx, landmarks, {color: '#ffffff', lineWidth: 1, radius: 2});

        // Determine Gesture
        // landmarks[8] = Index tip, landmarks[6] = Index PIP
        // landmarks[12] = Middle tip, landmarks[10] = Middle PIP
        const indexUp = landmarks[8].y < landmarks[6].y;
        const middleUp = landmarks[12].y < landmarks[10].y;
        const ringUp = landmarks[16].y < landmarks[14].y;
        const pinkyUp = landmarks[20].y < landmarks[18].y;
        
         // Convert normalized to pixel for index finger (drawing tip)
        const x = landmarks[8].x * canvasElement.width;
        const y = landmarks[8].y * canvasElement.height;

        // Check if Thumb and Pinky are joined (distance < 80px)
        const thumbTipX = landmarks[4].x * canvasElement.width;
        const thumbTipY = landmarks[4].y * canvasElement.height;
        const pinkyTipX = landmarks[20].x * canvasElement.width;
        const pinkyTipY = landmarks[20].y * canvasElement.height;
        const thumbPinkyJoined = Math.hypot(thumbTipX - pinkyTipX, thumbTipY - pinkyTipY) < 80;

        if (!thumbPinkyJoined) {
            thumbHoldStartTime = 0;
        }

        if (thumbPinkyJoined) {
            setActionState('WIPING');
            statusText.innerText = 'HOLD TO ERASE...';
            if (strokeStarted) {
                strokeStarted = false;
                canvasCtx.closePath();
            }
            previousPoint = null;
            
            if (thumbHoldStartTime === 0) {
                thumbHoldStartTime = Date.now();
            } else if (Date.now() - thumbHoldStartTime > 1000) {
                animateAndClearCanvas();
                thumbHoldStartTime = Date.now() + 2000; // Delay next trigger
            }
        } 
        else if (indexUp && !middleUp) {
            // DRAW MODE (Index only)
            setActionState('DRAWING');
            
            if (!strokeStarted) {
                saveState(); // Save state before starting a new stroke
                strokeStarted = true;
                previousPoint = { x, y };
                
                canvasCtx.beginPath();
                canvasCtx.moveTo(x, y);
            } else {
                // Distance check to fix clumsy lines and scattering
                const dist = Math.hypot(x - previousPoint.x, y - previousPoint.y);
                
                // Increased threshold from 150 to 500 to allow faster drawing without breaking lines
                if (dist > 500) {
                    // Tracking jittered, reset stroke
                    canvasCtx.beginPath();
                    canvasCtx.moveTo(x, y);
                } else {
                    // Apply brush settings
                    canvasCtx.lineWidth = penWidth;
                    canvasCtx.lineCap = 'round';
                    canvasCtx.lineJoin = 'round';
                    
                    canvasCtx.globalCompositeOperation = "source-over";
                    canvasCtx.strokeStyle = currentColor;
                    // Apply neon glow
                    const shadowPx = (glowLevel / 100) * 30; // Max 30px blur
                    canvasCtx.shadowBlur = shadowPx;
                    canvasCtx.shadowColor = currentColor;
                    spawnParticles(x, y, currentColor); // Star sprinkling

                    canvasCtx.lineTo(x, y);
                    canvasCtx.stroke();
                }
                previousPoint = { x, y };
            }
        } 
        else {
            // HOVER MODE (Two or more fingers, or closed hand)
            setActionState('HOVER');
            if (strokeStarted) {
                strokeStarted = false; // Stroke ended
                canvasCtx.closePath();
            }
            previousPoint = null;
        }

        // Draw tracking dot for the pen tip on hand canvas
        handCtx.beginPath();
        handCtx.arc(x, y, 6, 0, 2 * Math.PI);
        handCtx.fillStyle = currentColor;
        handCtx.fill();

    } else {
        // No hands
        thumbHoldStartTime = 0;
        setActionState('HOVER');
        if (strokeStarted) {
            strokeStarted = false;
            canvasCtx.closePath();
        }
        previousPoint = null;
    }
}

// MediaPipe Init
const hands = new Hands({locateFile: (file) => {
  return `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`;
}});
hands.setOptions({
  maxNumHands: 1,
  modelComplexity: 1,
  minDetectionConfidence: 0.7,
  minTrackingConfidence: 0.7
});
hands.onResults(onResults);

const camera = new Camera(videoElement, {
  onFrame: async () => {
    await hands.send({image: videoElement});
  },
  width: 1280,
  height: 720
});
camera.start();

// Event Listeners for UI
colorBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        colorBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        currentColor = btn.getAttribute('data-color');
    });
});

thicknessSlider.addEventListener('input', (e) => {
    penWidth = e.target.value;
    valThickness.innerText = `${penWidth}px`;
});

glowSlider.addEventListener('input', (e) => {
    glowLevel = e.target.value;
    valGlow.innerText = `${glowLevel}%`;
});

undoBtn.addEventListener('click', undo);

saveBtn.addEventListener('click', () => {
    // Combine video frame and canvas
    const downloadCanvas = document.createElement('canvas');
    downloadCanvas.width = canvasElement.width;
    downloadCanvas.height = canvasElement.height;
    const ctx = downloadCanvas.getContext('2d');
    
    // Draw video horizontally flipped since we mirror it in CSS
    ctx.translate(downloadCanvas.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(videoElement, 0, 0, downloadCanvas.width, downloadCanvas.height);
    
    // Draw strokes
    ctx.drawImage(canvasElement, 0, 0);
    
    const link = document.createElement('a');
    link.download = 'ar-drawing.png';
    link.href = downloadCanvas.toDataURL('image/png');
    link.click();
});
