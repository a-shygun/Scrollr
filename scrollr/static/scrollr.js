(() => {
  const feed = document.querySelector("#feed-root");
  if (!feed) return;

  let layout = localStorage.getItem("scrollr-layout") || "mosaic";
  if (layout === "single") layout = "column";
  let scrollMode = localStorage.getItem("scrollr-scroll-mode") || "step";
  let videoObserver;
  let masonryObserver;

  const postForm = (form, body = new FormData(form)) => fetch(form.action, {
    method: "POST",
    body,
    headers: { "X-Requested-With": "XMLHttpRequest" },
  });

  function updateLayout(next) {
    layout = next;
    localStorage.setItem("scrollr-layout", layout);
    feed.className = `feed ${layout}-feed`;
    document.querySelectorAll("[data-layout]").forEach(button => {
      button.classList.toggle("is-active", button.dataset.layout === layout);
    });
    observeFeed();
  }

  function observeFeed() {
    videoObserver?.disconnect();
    videoObserver = new IntersectionObserver(entries => entries.forEach(({ target, isIntersecting, intersectionRatio }) => {
      if (isIntersecting && intersectionRatio >= 0.35) {
        target.dataset.mediaActive = "true";
        target.preload = "auto";
        updateVideoLoading(target);
        target.play().catch(() => { });
      } else {
        target.pause();
        target.preload = "none";
        delete target.dataset.mediaActive;
        updateVideoLoading(target);
      }
    }), { threshold: [0, 0.35, 0.65, 0.9] });
    feed.querySelectorAll("video").forEach(video => videoObserver.observe(video));

    masonryObserver?.disconnect();
    if (layout !== "mosaic") return;
    const cards = feed.querySelectorAll(".clip-card");
    const packCards = () => {
      const style = getComputedStyle(feed);
      const row = parseFloat(style.gridAutoRows);
      const gap = parseFloat(style.rowGap);
      cards.forEach(card => {
        card.style.gridRowEnd = `span ${Math.ceil((card.offsetHeight + gap) / (row + gap))}`;
      });
    };
    masonryObserver = new ResizeObserver(packCards);
    cards.forEach(card => masonryObserver.observe(card));
    packCards();
  }

  function updateVideoLoading(video) {
    const loading = video.closest(".video-frame")?.querySelector("[data-video-loading]");
    const label = loading?.querySelector("[data-video-loading-label]");
    if (!loading || !label) return;
    if (video.error) {
      loading.hidden = false;
      label.textContent = "Unable to load video";
      return;
    }
    if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
      loading.hidden = true;
      return;
    }

    let bufferedSeconds = 0;
    for (let index = 0; index < video.buffered.length; index += 1) {
      bufferedSeconds += video.buffered.end(index) - video.buffered.start(index);
    }
    const percent = Number.isFinite(video.duration) && video.duration > 0
      ? Math.min(100, Math.floor(bufferedSeconds / video.duration * 100))
      : 0;
    label.textContent = `${video.dataset.mediaActive ? "Loading" : "Waiting"} · ${percent}%`;
    loading.hidden = false;
  }

  async function loadContinuousPage(pagination, link) {
    if (pagination.dataset.loading === "true") return;
    pagination.dataset.loading = "true";
    link.textContent = "Loading…";
    try {
      const response = await fetch(link.href, { headers: { "X-Requested-With": "XMLHttpRequest" } });
      if (!response.ok) throw new Error("Could not load the next page");
      const documentFragment = new DOMParser().parseFromString(await response.text(), "text/html");
      const cards = [...documentFragment.querySelectorAll("#feed-root > .clip-card")];
      cards.forEach(card => feed.append(card));
      observeFeed();

      const nextLink = documentFragment.querySelector("[data-continuous-pagination] [data-continuous-next]");
      if (nextLink) {
        link.href = nextLink.href;
        link.textContent = "Load more";
        delete pagination.dataset.loading;
      } else {
        pagination.remove();
      }
    } catch {
      link.textContent = "Load more (retry)";
      delete pagination.dataset.loading;
    }
  }

  function observeContinuousPagination() {
    const pagination = document.querySelector("[data-continuous-pagination]");
    const link = pagination?.querySelector("[data-continuous-next]");
    if (!pagination || !link || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) loadContinuousPage(pagination, link);
    }, { rootMargin: "700px 0px" });
    observer.observe(pagination);
  }

  function updateVideoSeek(video) {
    const seek = video.closest(".video-frame")?.querySelector("[data-video-seek]");
    if (!seek || !Number.isFinite(video.duration) || video.duration <= 0) return;
    const progress = video.currentTime / video.duration;
    seek.style.setProperty("--seek-progress", `${progress * 100}%`);
    if (!seek.matches(":active") && document.activeElement !== seek) {
      seek.value = String(Math.round(progress * Number(seek.max)));
    }
  }

  document.querySelectorAll("[data-layout]").forEach(button => button.addEventListener("click", () => updateLayout(button.dataset.layout)));
  const scrollModeButton = document.querySelector("[data-scroll-mode]");
  function updateScrollMode(next) {
    scrollMode = next;
    localStorage.setItem("scrollr-scroll-mode", scrollMode);
    document.documentElement.classList.toggle("free-scroll", scrollMode === "free");
    scrollModeButton.querySelector("[data-step-icon]").hidden = scrollMode !== "step";
    scrollModeButton.querySelector("[data-free-icon]").hidden = scrollMode !== "free";
    scrollModeButton.classList.toggle("is-active", scrollMode === "step");
    scrollModeButton.setAttribute("aria-pressed", String(scrollMode === "step"));
    scrollModeButton.title = scrollMode === "free" ? "Free scrolling (click for one post at a time)" : "One post at a time (click for free scrolling)";
    scrollModeButton.setAttribute("aria-label", scrollMode === "free" ? "Switch to one post at a time" : "Switch to free scrolling");
  }
  scrollModeButton?.addEventListener("click", () => updateScrollMode(scrollMode === "step" ? "free" : "step"));
  const headerMenus = [...document.querySelectorAll(".category-menu, .settings-menu, .search-menu")];
  const positionHeaderPanel = menu => {
    if (!menu.open) return;
    const trigger = menu.querySelector("summary").getBoundingClientRect();
    const panel = menu.querySelector(".category-panel");
    panel.style.left = `${Math.max(12, Math.min(trigger.left, window.innerWidth - panel.offsetWidth - 12))}px`;
    panel.style.top = `${Math.max(12, Math.min(trigger.bottom + 8, window.innerHeight - panel.offsetHeight - 12))}px`;
  };
  headerMenus.forEach(menu => menu.addEventListener("toggle", () => {
    if (menu.open) {
      headerMenus.filter(other => other !== menu).forEach(other => { other.open = false; });
      positionHeaderPanel(menu);
      menu.querySelector("#search")?.focus();
    }
  }));
  headerMenus.filter(menu => menu.open).forEach(positionHeaderPanel);
  window.addEventListener("resize", () => headerMenus.forEach(positionHeaderPanel));
  document.querySelectorAll('.settings-menu input[name="sort"]').forEach(input => input.addEventListener("change", () => {
    input.form.requestSubmit();
  }));
  document.querySelector('.settings-menu select[name="per_page"]')?.addEventListener("change", event => {
    event.currentTarget.form.requestSubmit();
  });
  document.querySelector(".shuffle-button")?.addEventListener("click", event => {
    event.currentTarget.form.method = "post";
  });

  const zoomStates = new WeakMap();
  const pinchDistance = touches => Math.hypot(
    touches[1].clientX - touches[0].clientX,
    touches[1].clientY - touches[0].clientY,
  );
  const pinchCenter = (touches, frame) => {
    const bounds = frame.getBoundingClientRect();
    return {
      x: (touches[0].clientX + touches[1].clientX) / 2 - bounds.left,
      y: (touches[0].clientY + touches[1].clientY) / 2 - bounds.top,
    };
  };
  const mediaPoint = (touch, frame) => {
    const bounds = frame.getBoundingClientRect();
    return { x: touch.clientX - bounds.left, y: touch.clientY - bounds.top };
  };
  const renderInlineZoom = (media, state) => {
    media.style.transform = `translate(${state.x}px, ${state.y}px) scale(${state.scale})`;
    const zoomed = state.scale > 1.01;
    media.classList.toggle("is-zoomed", zoomed);
    media.closest(".clip-card")?.classList.toggle("is-zoomed", zoomed);
  };

  feed.addEventListener("touchstart", event => {
    const media = event.target.closest(".video-frame img, .video-frame video");
    if (!media) return;
    const state = zoomStates.get(media) || { scale: 1, x: 0, y: 0, gesture: null };
    zoomStates.set(media, state);
    const frame = media.parentElement;
    if (event.touches.length >= 2) {
      event.preventDefault();
      state.gesture = {
        type: "pinch",
        distance: pinchDistance(event.touches),
        center: pinchCenter(event.touches, frame),
        scale: state.scale,
        x: state.x,
        y: state.y,
      };
    } else if (event.touches.length === 1 && state.scale > 1.01) {
      event.preventDefault();
      state.gesture = { type: "pan", point: mediaPoint(event.touches[0], frame), x: state.x, y: state.y };
    }
  }, { passive: false });

  feed.addEventListener("touchmove", event => {
    const media = event.target.closest(".video-frame img, .video-frame video");
    if (!media) return;
    const state = zoomStates.get(media);
    if (!state?.gesture) return;
    const frame = media.parentElement;
    if (event.touches.length >= 2 && state.gesture.type === "pinch") {
      event.preventDefault();
      const gesture = state.gesture;
      const center = pinchCenter(event.touches, frame);
      const scale = Math.max(0.2, gesture.scale * pinchDistance(event.touches) / Math.max(1, gesture.distance));
      const ratio = scale / gesture.scale;
      const imageCenterX = media.offsetLeft + media.offsetWidth / 2;
      const imageCenterY = media.offsetTop + media.offsetHeight / 2;
      state.scale = scale;
      state.x = center.x - imageCenterX - (gesture.center.x - imageCenterX - gesture.x) * ratio;
      state.y = center.y - imageCenterY - (gesture.center.y - imageCenterY - gesture.y) * ratio;
      if (scale <= 1) {
        state.scale = 1;
        state.x = 0;
        state.y = 0;
      }
      renderInlineZoom(media, state);
    } else if (event.touches.length === 1 && state.gesture.type === "pan") {
      event.preventDefault();
      const point = mediaPoint(event.touches[0], frame);
      state.x = state.gesture.x + point.x - state.gesture.point.x;
      state.y = state.gesture.y + point.y - state.gesture.point.y;
      renderInlineZoom(media, state);
    }
  }, { passive: false });

  const finishImageGesture = event => {
    const media = event.target.closest(".video-frame img, .video-frame video");
    const state = media && zoomStates.get(media);
    if (!state) return;
    if (event.touches.length === 1 && state.scale > 1.01) {
      state.gesture = { type: "pan", point: mediaPoint(event.touches[0], media.parentElement), x: state.x, y: state.y };
    } else {
      state.gesture = null;
    }
  };
  feed.addEventListener("touchend", finishImageGesture);
  feed.addEventListener("touchcancel", finishImageGesture);

  feed.addEventListener("click", event => {
    const button = event.target.closest("[data-audio-toggle]");
    if (!button) return;
    const video = button.closest(".clip-card")?.querySelector("video");
    if (!video) return;
    video.muted = !video.muted;
    const muted = video.muted;
    button.setAttribute("aria-pressed", String(!muted));
    button.setAttribute("aria-label", muted ? "Unmute video" : "Mute video");
    button.title = muted ? "Unmute video" : "Mute video";
    button.querySelector(".icon-audio-on").hidden = muted;
    button.querySelector(".icon-audio-off").hidden = !muted;
  });

  const deleteConfirmTimers = new WeakMap();
  feed.addEventListener("click", event => {
    if (event.target.closest(".post-actions, .video-controls")) return;
    const card = event.target.closest(".clip-card");
    const frame = card?.querySelector(".video-frame");
    if (!card || !frame) return;

    const bounds = frame.getBoundingClientRect();
    const position = (event.clientX - bounds.left) / bounds.width;
    if (window.matchMedia("(hover: none)").matches && position >= 1 / 3 && position <= 2 / 3) {
      card.classList.toggle("is-actions-visible");
    }
    if (position < 1 / 3) {
      event.preventDefault();
      const pendingTimer = deleteConfirmTimers.get(card);
      if (pendingTimer) {
        clearTimeout(pendingTimer);
        deleteConfirmTimers.delete(card);
        delete card.dataset.deletePending;
        card.querySelector(".delete-form")?.requestSubmit();
      } else {
        card.dataset.deletePending = "true";
        deleteConfirmTimers.set(card, setTimeout(() => {
          deleteConfirmTimers.delete(card);
          delete card.dataset.deletePending;
        }, 900));
      }
      return;
    }

    if (position > 2 / 3) {
      event.preventDefault();
      card.querySelector(".favorite-form")?.requestSubmit();
    }
  });

  feed.addEventListener("timeupdate", event => {
    if (event.target instanceof HTMLVideoElement) updateVideoSeek(event.target);
  }, true);
  feed.addEventListener("loadedmetadata", event => {
    if (event.target instanceof HTMLVideoElement) updateVideoSeek(event.target);
  }, true);
  ["loadstart", "progress", "loadedmetadata", "loadeddata", "canplay", "emptied", "error"].forEach(type => {
    feed.addEventListener(type, event => {
      if (event.target instanceof HTMLVideoElement) updateVideoLoading(event.target);
    }, true);
  });
  feed.addEventListener("input", event => {
    const seek = event.target.closest("[data-video-seek]");
    if (!seek) return;
    const video = seek.closest(".video-frame")?.querySelector("video");
    if (!video || !Number.isFinite(video.duration) || video.duration <= 0) return;
    video.currentTime = video.duration * Number(seek.value) / Number(seek.max);
    seek.style.setProperty("--seek-progress", `${Number(seek.value) / Number(seek.max) * 100}%`);
  });

  feed.addEventListener("submit", async event => {
    const form = event.target.closest(".favorite-form, .delete-form");
    if (!form) return;
    event.preventDefault();

    const button = form.querySelector("button");
    const isDelete = form.classList.contains("delete-form");
    if (isDelete) {
      const post = form.closest(".clip-card");
      const nextPost = post.nextElementSibling;
      const originalContent = post.innerHTML;
      const formData = new FormData(form);
      const deadline = Date.now() + 5000;
      let finished = false;
      post.innerHTML = '<div class="delete-undo-state"><p>Post deleted</p><button type="button" class="delete-undo-button">Undo · 5</button></div>';
      if (layout === "column" && nextPost) {
        requestAnimationFrame(() => nextPost.scrollIntoView({ behavior: "smooth", block: "center" }));
      }
      const undoButton = post.querySelector(".delete-undo-button");
      const restorePost = () => {
        if (finished) return;
        finished = true;
        clearTimeout(deleteTimer);
        clearInterval(countdownTimer);
        post.innerHTML = originalContent;
        observeFeed();
      };
      const deleteTimer = setTimeout(async () => {
        if (finished) return;
        finished = true;
        clearInterval(countdownTimer);
        post.innerHTML = '<div class="delete-undo-state"><p>Deleting…</p></div>';
        try {
          const response = await postForm(form, formData);
          if (!response.ok) throw new Error("Could not delete post");
          post.remove();
          observeFeed();
        } catch {
          finished = false;
          post.innerHTML = originalContent;
          observeFeed();
        }
      }, 5000);
      const countdownTimer = setInterval(() => {
        const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
        if (undoButton.isConnected) undoButton.textContent = `Undo · ${remaining}`;
      }, 1000);
      undoButton.addEventListener("click", restorePost, { once: true });
      return;
    }
    if (form.dataset.pending === "true") return;
    form.dataset.pending = "true";
    button.disabled = true;
    try {
      const response = await postForm(form);
      if (!response.ok) throw new Error("Post action failed");
      const result = await response.json();
      const post = form.closest(".clip-card");
      button.classList.toggle("is-active", result.favorite);
      post.classList.toggle("is-favorite", result.favorite);
      if (!result.favorite && feed.dataset.favoriteFilter === "true") {
        window.location.reload();
      } else {
        button.disabled = false;
        delete form.dataset.pending;
      }
    } catch {
      button.disabled = false;
      delete form.dataset.pending;
    }
  });

  updateLayout(layout);
  updateScrollMode(scrollMode);
  observeContinuousPagination();

})();
