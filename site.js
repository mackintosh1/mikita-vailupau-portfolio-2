const pad = (number) => String(number).padStart(2, '0');
const readData = (id) => JSON.parse(document.getElementById(id).textContent);

function arrangeGallery(gallery) {
  const frames = [...gallery.querySelectorAll('[data-frame]')];
  const isCompact = gallery.classList.contains('frames-compact');
  const portrait = !isCompact && gallery.querySelector('.frame-portrait');
  let lastSize = '';
  let lastColumnCount;

  function layout() {
    let style = getComputedStyle(gallery);
    const columnCount = Number(style.getPropertyValue('--gallery-columns'));
    const portraitLimit = portrait ? parseFloat(getComputedStyle(portrait).maxWidth) : NaN;
    const size = [gallery.clientWidth, columnCount, portraitLimit].join(':');
    if (size === lastSize) return;

    // Clear previous placements before measuring tracks at a new breakpoint.
    if (columnCount !== lastColumnCount) {
      gallery.classList.remove('is-packed');
      lastColumnCount = columnCount;
      style = getComputedStyle(gallery);
    }
    if (columnCount < 2) {
      lastSize = size;
      return;
    }
    const widths = style.gridTemplateColumns.split(' ').map(parseFloat);

    const step = 2;
    const gap = parseFloat(style.columnGap || style.gridColumnGap);
    if (widths.length !== columnCount || widths.some((width) => !(width > 0)) || !Number.isFinite(gap)) return;
    lastSize = size;
    const gapRows = Math.ceil(gap / step);
    const offsets = widths.map(() => 0);
    if (!isCompact) offsets[1] = Math.round(gap / step);

    // Place the opening composition as designed, then fill the shortest stack.
    const preferred = isCompact ? [] : [0, 1, 1, 0];

    frames.forEach((frame, index) => {
      const column = index < preferred.length ? preferred[index] : offsets.indexOf(Math.min(...offsets));
      const photo = frame.querySelector('img');
      const limited = Number.isFinite(portraitLimit) && frame.classList.contains('frame-portrait');
      const width = limited ? Math.min(widths[column], portraitLimit) : widths[column];
      const imageHeight = width * Number(photo.getAttribute('height')) / Number(photo.getAttribute('width'));
      const rows = Math.ceil(imageHeight / step);
      const centered = isCompact && index === frames.length - 1 && Math.abs(offsets[0] - offsets[1]) <= gapRows;
      frame.classList.toggle('frame-centered', centered);
      frame.style.setProperty('--stack-column', centered ? '1 / -1' : column + 1);
      frame.style.setProperty('--stack-row', (centered ? Math.max(...offsets) : offsets[column]) + 1);
      frame.style.setProperty('--stack-span', rows);
      offsets[column] += rows + (isCompact ? gapRows : column ? 19 : 12);
    });
    gallery.classList.add('is-packed');
  }

  layout();
  if ('ResizeObserver' in window) new ResizeObserver(layout).observe(gallery);
  if (portrait || !('ResizeObserver' in window)) window.addEventListener('resize', layout);
}

function onSwipe(area, step) {
  let start;
  area.addEventListener('touchstart', (event) => {
    start = event.touches.length === 1 ? event.touches[0] : null;
  }, { passive: true });
  area.addEventListener('touchend', (event) => {
    if (!start || event.touches.length) return;
    const dx = event.changedTouches[0].clientX - start.clientX;
    const dy = event.changedTouches[0].clientY - start.clientY;
    if (Math.abs(dx) > 43 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
    start = null;
  }, { passive: true });
  area.addEventListener('touchcancel', () => { start = null; });
}

function setupCarousel(carousel) {
  const slides = readData('carousel-data');
  if (slides.length < 2) return;

  const stage = carousel.querySelector('.carousel-stage');
  const current = stage.querySelector('[data-frame]');
  const slots = [stage.querySelector('[data-slide="-1"]'), current.parentElement, stage.querySelector('[data-slide="1"]')];
  const count = carousel.querySelector('[data-carousel-count]');
  const caption = carousel.querySelector('[data-carousel-caption]');
  const status = carousel.querySelector('[data-carousel-status]');
  const segments = [...carousel.querySelectorAll('.carousel-progress span')];
  let selected = 0;

  const wrap = (index) => (index + slides.length) % slides.length;
  function step(direction) {
    segments[selected].classList.remove('is-active');
    selected = wrap(selected + direction);
    slots.forEach((slot, index) => {
      const slide = slides[wrap(selected + index - 1)];
      const picture = slot.querySelector('picture');
      const photo = picture.querySelector('img');
      slot.dataset.series = slide.projectSlug;
      picture.querySelector('source').srcset = slide.webpSrcset;
      photo.alt = slide.alt;
      photo.width = slide.width;
      photo.height = slide.height;
      photo.srcset = slide.srcset;
      photo.src = slide.src;
    });

    const slide = slides[selected];
    current.href = slide.full;
    current.dataset.frame = slide.viewerIndex;
    current.setAttribute('aria-label', `Enlarge: ${slide.alt}`);
    caption.href = slide.projectLink;
    caption.textContent = slide.projectName;
    count.textContent = `${pad(selected + 1)} / ${pad(slides.length)}`;
    status.textContent = `${slide.projectName}, ${selected + 1} of ${slides.length}`;
    segments[selected].classList.add('is-active');
  }

  carousel.querySelectorAll('[data-carousel-step]').forEach((button) => {
    button.hidden = false;
    button.addEventListener('click', () => step(Number(button.dataset.carouselStep)));
  });
  carousel.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    step(event.key === 'ArrowLeft' ? -1 : 1);
  });
  onSwipe(stage, step);
}

function setupViewer() {
  const dialog = document.querySelector('.viewer');
  const nativeDialog = typeof dialog.showModal === 'function';
  const background = nativeDialog ? [] : [...document.body.children].filter((element) =>
    element !== dialog && element.tagName !== 'SCRIPT' && !element.hasAttribute('aria-hidden'));
  const photos = readData('photo-data');
  const photoArea = dialog.querySelector('.viewer-photo');
  const webp = photoArea.querySelector('source');
  const photo = dialog.querySelector('img');
  const close = dialog.querySelector('[data-viewer-close]');
  const previous = dialog.querySelector('[data-viewer-step="-1"]');
  const next = dialog.querySelector('[data-viewer-step="1"]');
  const counter = dialog.querySelector('[data-viewer-count]');
  const series = dialog.querySelector('[data-viewer-series]');
  let selected = 0;
  let opener;

  function sizePhoto() {
    const frame = photos[selected];
    const width = Math.min(photoArea.clientWidth, photoArea.clientHeight * frame.width / frame.height);
    const size = `${Math.max(1, Math.ceil(width))}px`;
    photo.sizes = size;
    webp.sizes = size;
  }

  function display(index) {
    const frame = photos[index];
    if (!frame) return;
    selected = index;
    sizePhoto();
    photo.alt = frame.alt;
    photo.width = frame.width;
    photo.height = frame.height;
    webp.srcset = frame.webpSrcset;
    photo.srcset = frame.srcset;
    photo.src = frame.src;
    if (series) {
      series.href = frame.projectLink;
      series.textContent = frame.projectName;
      series.setAttribute('aria-label', `View series: ${frame.projectName}`);
    }
    counter.textContent = `${pad(index + 1)} / ${pad(photos.length)}`;
    previous.disabled = index === 0;
    next.disabled = index === photos.length - 1;
  }

  function step(direction) {
    const focus = document.activeElement;
    display(selected + direction);
    if (focus === previous && previous.disabled) next.focus();
    if (focus === next && next.disabled) previous.focus();
  }

  function finishClose() {
    document.documentElement.classList.remove('viewer-open');
    background.forEach((element) => element.removeAttribute('aria-hidden'));
    webp.removeAttribute('srcset');
    photo.removeAttribute('srcset');
    photo.removeAttribute('src');
    opener.focus({ preventScroll: true });
  }

  function closeViewer() {
    if (nativeDialog) {
      dialog.close();
    } else {
      dialog.removeAttribute('open');
      finishClose();
    }
  }

  document.querySelector('[data-gallery]').addEventListener('click', (event) => {
    const link = event.target.closest('[data-frame]');
    if (!link || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    opener = link;
    document.documentElement.classList.add('viewer-open');
    if (nativeDialog) {
      dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
      close.focus();
      background.forEach((element) => element.setAttribute('aria-hidden', 'true'));
    }
    display(Number(link.dataset.frame));
  });
  dialog.addEventListener('click', (event) => {
    if (event.target.closest('[data-viewer-close]')) {
      closeViewer();
      return;
    }
    const button = event.target.closest('[data-viewer-step]');
    if (!button) return;
    step(Number(button.dataset.viewerStep));
  });
  dialog.addEventListener('keydown', (event) => {
    if (!nativeDialog && event.key === 'Escape') {
      event.preventDefault();
      closeViewer();
    }
    if (!nativeDialog && event.key === 'Tab') {
      const controls = dialog.querySelectorAll('a[href], button:not(:disabled)');
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey ? document.activeElement === first : document.activeElement === last) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    }
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    step(event.key === 'ArrowLeft' ? -1 : 1);
  });
  onSwipe(photoArea, step);
  dialog.addEventListener('close', finishClose);
  window.addEventListener('resize', () => {
    if (dialog.hasAttribute('open')) sizePhoto();
  });
}

const gallery = document.querySelector('.frames[data-gallery]');
if (gallery) arrangeGallery(gallery);
const carousel = document.querySelector('[data-carousel]');
if (carousel) setupCarousel(carousel);
if (document.getElementById('photo-data')) setupViewer();
