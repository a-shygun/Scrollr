(() => {
  const feed = document.querySelector("#feed-root");
  if (!feed) return;

  let layout = localStorage.getItem("scrollr-layout") || "mosaic";
  if (layout === "single") layout = "column";
  if (!new Set(["mosaic", "column", "swipe"]).has(layout)) layout = "mosaic";
  let scrollMode = localStorage.getItem("scrollr-scroll-mode") || "step";
  let videoObserver;
  let masonryObserver;
  let continuousPageLoad = null;
  let swipePointer = null;
  let swipeScrollFrame = null;
  let suppressSwipeClick = null;
  const swipeOverlayTimers = new WeakMap();
  const resultCount = document.querySelector(".result-count");

  const postForm = (form, body = new FormData(form)) => fetch(form.action, {
    method: "POST",
    body,
    headers: { "X-Requested-With": "XMLHttpRequest" },
  });

  function updateLayout(next) {
    layout = next;
    localStorage.setItem("scrollr-layout", layout);
    feed.className = `feed ${layout}-feed`;
    document.documentElement.classList.toggle("swipe-mode", layout === "swipe");
    document.querySelectorAll("[data-layout]").forEach(button => {
      button.classList.toggle("is-active", button.dataset.layout === layout);
      button.setAttribute("aria-pressed", String(button.dataset.layout === layout));
    });
    if (layout !== "swipe") {
      swipeCards().forEach(card => {
        card.classList.remove("is-actions-visible");
        card.querySelectorAll(".swipe-feedback [data-swipe-feedback]").forEach(label => {
          label.style.opacity = "";
        });
        clearTimeout(swipeOverlayTimers.get(card));
        swipeOverlayTimers.delete(card);
      });
    }
    if (layout === "swipe") {
      if (!feed.querySelector(".clip-card.is-current")) initializeSwipePosition();
      updateCurrentSwipeCard();
    }
    updateSwipeControls();
    observeFeed();
  }

  function swipeCards() {
    return [...feed.querySelectorAll(":scope > .clip-card")];
  }

  function initializeSwipePosition() {
    const cards = swipeCards();
    if (!cards.length) {
      updateSwipeControls();
      return;
    }
    const startAtEnd = new URLSearchParams(window.location.search).get("swipe_position") === "last";
    const card = cards[startAtEnd ? cards.length - 1 : 0];
    setSwipeCard(card, false);
    if (startAtEnd) card.scrollIntoView({ behavior: "auto", block: "center" });
  }

  function setSwipeCard(card, shouldObserve = true) {
    const cards = swipeCards();
    cards.forEach(item => {
      item.classList.remove("is-current", "is-dragging", "is-actions-visible");
      item.style.removeProperty("transform");
      delete item.dataset.swipeDirection;
      clearTimeout(swipeOverlayTimers.get(item));
      swipeOverlayTimers.delete(item);
      item.querySelectorAll("[data-swipe-feedback]").forEach(label => { label.style.opacity = ""; });
    });
    if (card && feed.contains(card)) card.classList.add("is-current");
    updateSwipeControls();
    if (shouldObserve) observeFeed();
  }

  function pageLink(direction) {
    const links = [...document.querySelectorAll(".pagination a")];
    if (direction > 0) {
      return links.find(link => link.hasAttribute("data-continuous-next"))
        || links.find(link => link.textContent.trim().toLowerCase() === "next");
    }
    return links.find(link => link.textContent.trim().toLowerCase() === "previous");
  }

  function updateSwipeControls() {
    const empty = feed.querySelector("[data-swipe-empty]");
    if (empty) empty.hidden = layout !== "swipe" || swipeCards().length > 0;
  }

  function revealSwipeOverlays(card) {
    if (!card || layout !== "swipe") return;
    card.classList.add("is-actions-visible");
    card.querySelectorAll(".swipe-feedback [data-swipe-feedback]").forEach(label => {
      label.style.opacity = ".55";
    });
    clearTimeout(swipeOverlayTimers.get(card));
    swipeOverlayTimers.set(card, setTimeout(() => {
      card.classList.remove("is-actions-visible");
      card.querySelectorAll(".swipe-feedback [data-swipe-feedback]").forEach(label => {
        label.style.opacity = "";
      });
      swipeOverlayTimers.delete(card);
    }, 3000));
  }

  function updateCurrentSwipeCard() {
    if (layout !== "swipe") return;
    const cards = swipeCards();
    if (!cards.length) {
      updateSwipeControls();
      return;
    }
    const viewportCenter = window.innerHeight / 2;
    let closest = cards[0];
    let closestDistance = Infinity;
    cards.forEach(card => {
      const bounds = card.getBoundingClientRect();
      const distance = Math.abs(bounds.top + bounds.height / 2 - viewportCenter);
      if (distance < closestDistance) {
        closest = card;
        closestDistance = distance;
      }
    });
    cards.forEach(card => {
      card.classList.toggle("is-current", card === closest);
      if (card !== closest) {
        card.classList.remove("is-actions-visible");
        card.querySelectorAll(".swipe-feedback [data-swipe-feedback]").forEach(label => {
          label.style.opacity = "";
        });
        clearTimeout(swipeOverlayTimers.get(card));
        swipeOverlayTimers.delete(card);
      }
    });
    updateSwipeControls();
  }

  function updateResultCountAfterDelete() {
    if (!resultCount) return;
    const current = Number(resultCount.dataset.count);
    if (!Number.isFinite(current)) return;
    const next = Math.max(0, current - 1);
    resultCount.dataset.count = String(next);
    resultCount.textContent = String(next);
    resultCount.setAttribute("aria-label", `${next} ${next === 1 ? "post" : "posts"}`);
    resultCount.title = `${next} ${next === 1 ? "post" : "posts"}`;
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
        const card = target.closest(".clip-card");
        const bounds = target.getBoundingClientRect();
        const stillVisible = bounds.bottom > 0 && bounds.top < window.innerHeight
          && bounds.right > 0 && bounds.left < window.innerWidth;
        if (card?.classList.contains("is-zoomed") && stillVisible) {
          target.dataset.mediaActive = "true";
          target.preload = "auto";
          target.play().catch(() => { });
          updateVideoLoading(target);
          return;
        }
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
    if (pagination.dataset.loading === "true") return continuousPageLoad || false;
    pagination.dataset.loading = "true";
    link.textContent = "Loading…";
    continuousPageLoad = (async () => {
      try {
        const response = await fetch(link.href, { headers: { "X-Requested-With": "XMLHttpRequest" } });
        if (!response.ok) throw new Error("Could not load the next page");
        const documentFragment = new DOMParser().parseFromString(await response.text(), "text/html");
        const cards = [...documentFragment.querySelectorAll("#feed-root > .clip-card")];
        cards.forEach(card => feed.append(card));
        updateSwipeControls();
        observeFeed();

        const nextLink = documentFragment.querySelector("[data-continuous-pagination] [data-continuous-next]");
        if (nextLink) {
          link.href = nextLink.href;
          link.textContent = "Load more";
          delete pagination.dataset.loading;
        } else {
          pagination.remove();
        }
        return cards.length > 0;
      } catch {
        link.textContent = "Load more (retry)";
        delete pagination.dataset.loading;
        return false;
      } finally {
        continuousPageLoad = null;
      }
    })();
    return continuousPageLoad;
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

  async function moveSwipe(direction) {
    if (layout !== "swipe") return;
    let cards = swipeCards();
    let currentIndex = cards.findIndex(card => card.classList.contains("is-current"));
    if (currentIndex < 0 && cards.length) {
      updateCurrentSwipeCard();
      currentIndex = cards.findIndex(card => card.classList.contains("is-current"));
    }
    if (currentIndex < 0) return;

    let targetIndex = currentIndex + direction;
    if (targetIndex >= 0 && targetIndex < cards.length) {
      setSwipeCard(cards[targetIndex], false);
      cards[targetIndex].scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }

    if (direction > 0) {
      const pagination = document.querySelector("[data-continuous-pagination]");
      const link = pagination?.querySelector("[data-continuous-next]");
      if (pagination && link) {
        await loadContinuousPage(pagination, link);
        cards = swipeCards();
        targetIndex = currentIndex + 1;
        if (targetIndex < cards.length) {
          setSwipeCard(cards[targetIndex], false);
          cards[targetIndex].scrollIntoView({ behavior: "smooth", block: "center" });
        }
        return;
      }
    }

    const link = pageLink(direction);
    if (!link) return;
    const currentCard = cards[currentIndex];
    if (!document.querySelector("[data-continuous-pagination]")
      && (currentCard.querySelector(".delete-undo-state")
        || currentCard.querySelector(".favorite-form")?.dataset.pending === "true")) return;
    const url = new URL(link.href, window.location.href);
    if (direction < 0) url.searchParams.set("swipe_position", "last");
    else url.searchParams.delete("swipe_position");
    window.location.assign(url.href);
  }

  function performSwipeAction(card, action) {
    if (!card || layout !== "swipe") return;
    if (action === "delete") {
      card.querySelector(".delete-form")?.requestSubmit();
    } else if (action === "favorite" && !card.classList.contains("is-favorite")) {
      card.querySelector(".favorite-form")?.requestSubmit();
    }
    moveSwipe(1);
  }

  function resetSwipeDrag(card) {
    if (!card) return;
    card.classList.remove("is-dragging");
    card.style.removeProperty("transform");
    delete card.dataset.swipeDirection;
    card.querySelectorAll("[data-swipe-feedback]").forEach(label => { label.style.opacity = ""; });
  }

  function updateSwipeDrag(card, deltaX) {
    const direction = deltaX < 0 ? "delete" : "favorite";
    card.dataset.swipeDirection = direction;
    card.classList.add("is-dragging");
    card.style.transform = `translateX(${deltaX}px) rotate(${deltaX * 0.035}deg)`;
    const distance = Math.abs(deltaX);
    const opacity = String(Math.min(0.72, distance / 160));
    card.querySelectorAll("[data-swipe-feedback]").forEach(label => {
      label.style.opacity = label.dataset.swipeFeedback === direction ? opacity : "0";
    });
  }

  function finishSwipeDrag(card, direction, deltaX) {
    suppressSwipeClick = { card, expires: Date.now() + 700 };
    const moveX = direction === "delete" ? -card.clientWidth : direction === "favorite" ? card.clientWidth : 0;
    const complete = () => {
      resetSwipeDrag(card);
      performSwipeAction(card, direction);
    };
    if (typeof card.animate !== "function") {
      complete();
      return;
    }
    const duration = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : 180;
    const animation = card.animate([
      { transform: `translateX(${deltaX}px) rotate(${deltaX * 0.035}deg)` },
      { transform: `translateX(${moveX}px) rotate(${moveX * 0.035}deg)` },
    ], { duration, easing: "cubic-bezier(.2,.8,.2,1)" });
    animation.onfinish = complete;
    animation.oncancel = complete;
  }

  feed.addEventListener("pointerdown", event => {
    if (layout !== "swipe" || !event.isPrimary || event.button !== 0) return;
    if (event.target.closest("button, input, .post-actions, .video-controls")) return;
    const card = event.target.closest(".clip-card");
    if (!card) return;
    const media = card.querySelector("img, video");
    if (media && (zoomStates.get(media)?.scale || 1) > 1.01) return;
    if (media instanceof HTMLVideoElement) {
      const frame = media.closest(".video-frame");
      const bounds = frame?.getBoundingClientRect();
      if (bounds && event.clientY > bounds.top + bounds.height * (2 / 3)) return;
    }
    setSwipeCard(card, false);
    revealSwipeOverlays(card);
    swipePointer = { pointerId: event.pointerId, card, startX: event.clientX, startY: event.clientY };
  });

  feed.addEventListener("pointermove", event => {
    if (!swipePointer || event.pointerId !== swipePointer.pointerId) return;
    const deltaX = event.clientX - swipePointer.startX;
    const deltaY = event.clientY - swipePointer.startY;
    if (Math.abs(deltaY) > 7 && Math.abs(deltaY) > Math.abs(deltaX)) {
      resetSwipeDrag(swipePointer.card);
      swipePointer = null;
      return;
    }
    if (Math.abs(deltaX) > 5 && Math.abs(deltaX) > Math.abs(deltaY)) {
      if (!swipePointer.captured) {
        swipePointer.card.setPointerCapture?.(event.pointerId);
        swipePointer.captured = true;
      }
      updateSwipeDrag(swipePointer.card, deltaX);
    }
  });

  feed.addEventListener("pointerup", event => {
    if (!swipePointer || event.pointerId !== swipePointer.pointerId) return;
    const gesture = swipePointer;
    swipePointer = null;
    const deltaX = event.clientX - gesture.startX;
    const deltaY = event.clientY - gesture.startY;
    const threshold = Math.max(72, gesture.card.clientWidth * 0.18);
    if (Math.abs(deltaX) < threshold || Math.abs(deltaX) <= Math.abs(deltaY)) {
      resetSwipeDrag(gesture.card);
      return;
    }
    const direction = deltaX < 0 ? "delete" : "favorite";
    finishSwipeDrag(gesture.card, direction, deltaX);
  });

  feed.addEventListener("pointercancel", event => {
    if (swipePointer?.pointerId !== event.pointerId) return;
    resetSwipeDrag(swipePointer.card);
    swipePointer = null;
  });

  feed.addEventListener("click", event => {
    const media = event.target.closest(".video-frame img, .video-frame video");
    const mediaState = media && zoomStates.get(media);
    if (mediaState?.suppressClickUntil > Date.now()) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (!suppressSwipeClick) return;
    const suppressed = suppressSwipeClick;
    suppressSwipeClick = null;
    if (Date.now() <= suppressed.expires && event.detail > 0
      && !event.target.closest("button, input, .post-actions, .video-controls")
      && event.target.closest(".clip-card") === suppressed.card) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);

  document.addEventListener("keydown", event => {
    if (layout !== "swipe" || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.target.matches("input, textarea, select, [contenteditable='true']")) return;
    const card = feed.querySelector(".clip-card.is-current");
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      performSwipeAction(card, "delete");
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      performSwipeAction(card, "favorite");
    }
  });

  function updateVideoSeek(video) {
    const seek = video.closest(".video-frame")?.querySelector("[data-video-seek]");
    if (!seek || !Number.isFinite(video.duration) || video.duration <= 0) return;
    const progress = video.currentTime / video.duration;
    seek.style.setProperty("--seek-progress", `${progress * 100}%`);
    if (!seek.matches(":active") && document.activeElement !== seek) {
      seek.value = String(Math.round(progress * Number(seek.max)));
    }
  }

  document.querySelectorAll("[data-layout]").forEach(button => button.addEventListener("click", () => {
    updateLayout(button.dataset.layout);
    button.closest("details")?.removeAttribute("open");
  }));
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
  document.querySelectorAll('.category-menu input[type="checkbox"]').forEach(input => input.addEventListener("change", () => {
    const form = input.form;
    if (!form) return;
    let openMarker = form.querySelector('input[name="filter_menu_open"]');
    if (!openMarker) {
      openMarker = document.createElement("input");
      openMarker.type = "hidden";
      openMarker.name = "filter_menu_open";
      openMarker.value = "1";
      form.append(openMarker);
    }
    form.requestSubmit();
  }));
  const positionHeaderPanel = menu => {
    if (!menu.open) return;
    const trigger = menu.querySelector("summary").getBoundingClientRect();
    const panel = menu.querySelector(".category-panel");
    panel.style.left = `${Math.max(12, Math.min(trigger.left, window.innerWidth - panel.offsetWidth - 12))}px`;
    panel.style.top = `${Math.max(12, Math.min(trigger.bottom + 8, window.innerHeight - panel.offsetHeight - 12))}px`;
  };
  headerMenus.forEach(menu => menu.querySelector("summary")?.addEventListener("click", event => {
    event.preventDefault();
    menu.open = !menu.open;
  }));
  headerMenus.forEach(menu => menu.addEventListener("toggle", () => {
    if (menu.open) {
      headerMenus.filter(other => other !== menu).forEach(other => { other.open = false; });
      positionHeaderPanel(menu);
      menu.querySelector("#search")?.focus();
    } else if (menu.matches(".category-menu")) {
      menu.closest("form")?.querySelector('input[name="filter_menu_open"]')?.remove();
      const url = new URL(window.location.href);
      if (url.searchParams.has("filter_menu_open")) {
        url.searchParams.delete("filter_menu_open");
        window.history.replaceState(null, "", url);
      }
    }
  }));
  headerMenus.filter(menu => menu.open).forEach(positionHeaderPanel);
  window.addEventListener("resize", () => {
    updateCurrentSwipeCard();
    headerMenus.forEach(positionHeaderPanel);
  });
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
    if (event.touches.length >= 2 && swipePointer) {
      resetSwipeDrag(swipePointer.card);
      swipePointer = null;
    }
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
      state.pinchInProgress = true;
      state.wasPlayingBeforePinch = media instanceof HTMLVideoElement && !media.paused;
      media.closest(".clip-card")?.classList.add("is-zoom-gesture");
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
    if (state.pinchInProgress && event.cancelable) event.preventDefault();
    if (state.pinchInProgress && event.touches.length === 0) {
      state.suppressClickUntil = Date.now() + 700;
      if (media instanceof HTMLVideoElement && state.wasPlayingBeforePinch && media.paused) {
        media.play().catch(() => { });
      }
      state.pinchInProgress = false;
      state.wasPlayingBeforePinch = false;
      media.closest(".clip-card")?.classList.remove("is-zoom-gesture");
    }
    if (event.touches.length === 1 && state.scale > 1.01) {
      state.gesture = { type: "pan", point: mediaPoint(event.touches[0], media.parentElement), x: state.x, y: state.y };
    } else {
      state.gesture = null;
    }
  };
  feed.addEventListener("touchend", finishImageGesture, { passive: false });
  feed.addEventListener("touchcancel", finishImageGesture, { passive: false });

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
    if (layout === "swipe") {
      revealSwipeOverlays(card);
      return;
    }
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
      const previousPost = post.previousElementSibling;
      const originalContent = post.innerHTML;
      const formData = new FormData(form);
      const deadline = Date.now() + 5000;
      let finished = false;
      post.innerHTML = '<div class="delete-undo-state"><p>Post deleted</p><button type="button" class="delete-undo-button">Undo · 5</button></div>';
      if ((layout === "column" || layout === "swipe") && nextPost) {
        requestAnimationFrame(() => nextPost.scrollIntoView({ behavior: "smooth", block: "center" }));
      }
      const undoButton = post.querySelector(".delete-undo-button");
      const restorePost = () => {
        if (finished) return;
        finished = true;
        clearTimeout(deleteTimer);
        clearInterval(countdownTimer);
        post.innerHTML = originalContent;
        updateSwipeControls();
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
          const replacement = nextPost?.matches(".clip-card") ? nextPost : previousPost?.matches(".clip-card") ? previousPost : null;
          const wasCurrentSwipeCard = post.classList.contains("is-current");
          post.remove();
          updateResultCountAfterDelete();
          if (layout === "swipe" && wasCurrentSwipeCard) setSwipeCard(replacement);
          else {
            updateSwipeControls();
            observeFeed();
          }
        } catch {
          finished = false;
          post.innerHTML = originalContent;
          updateSwipeControls();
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
    updateSwipeControls();
    try {
      const response = await postForm(form);
      if (!response.ok) throw new Error("Post action failed");
      const result = await response.json();
      const post = form.closest(".clip-card");
      button.classList.toggle("is-active", result.favorite);
      post.classList.toggle("is-favorite", result.favorite);
      button.setAttribute("aria-label", result.favorite ? "Remove from favorites" : "Add to favorites");
      button.setAttribute("aria-pressed", String(result.favorite));
      button.title = result.favorite ? "Remove from favorites" : "Add to favorites";
      if (!result.favorite && feed.dataset.favoriteFilter === "true") {
        window.location.reload();
      } else {
        button.disabled = false;
        delete form.dataset.pending;
        updateSwipeControls();
      }
    } catch {
      button.disabled = false;
      delete form.dataset.pending;
      updateSwipeControls();
    }
  });

  window.addEventListener("scroll", () => {
    if (layout !== "swipe" || swipeScrollFrame !== null) return;
    swipeScrollFrame = requestAnimationFrame(() => {
      swipeScrollFrame = null;
      updateCurrentSwipeCard();
    });
  }, { passive: true });

  updateLayout(layout);
  updateScrollMode(scrollMode);
  observeContinuousPagination();

})();
