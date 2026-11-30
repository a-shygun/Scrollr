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
        target.muted = true;
        if (target.preload === "none") target.preload = "metadata";
        target.play().catch(() => { });
      } else {
        target.pause();
        target.preload = "none";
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
  window.addEventListener("resize", () => headerMenus.forEach(positionHeaderPanel));
  document.querySelectorAll('.settings-menu input[name="sort"]').forEach(input => input.addEventListener("change", () => {
    input.form.requestSubmit();
  }));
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
  const imagePoint = (touch, frame) => {
    const bounds = frame.getBoundingClientRect();
    return { x: touch.clientX - bounds.left, y: touch.clientY - bounds.top };
  };
  const renderInlineZoom = (image, state) => {
    image.style.transform = `translate(${state.x}px, ${state.y}px) scale(${state.scale})`;
    image.classList.toggle("is-zoomed", state.scale > 1.01);
  };

  feed.addEventListener("touchstart", event => {
    const image = event.target.closest(".video-frame img");
    if (!image) return;
    const state = zoomStates.get(image) || { scale: 1, x: 0, y: 0, gesture: null };
    zoomStates.set(image, state);
    const frame = image.parentElement;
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
      state.gesture = { type: "pan", point: imagePoint(event.touches[0], frame), x: state.x, y: state.y };
    }
  }, { passive: false });

  feed.addEventListener("touchmove", event => {
    const image = event.target.closest(".video-frame img");
    if (!image) return;
    const state = zoomStates.get(image);
    if (!state?.gesture) return;
    const frame = image.parentElement;
    if (event.touches.length >= 2 && state.gesture.type === "pinch") {
      event.preventDefault();
      const gesture = state.gesture;
      const center = pinchCenter(event.touches, frame);
      const scale = Math.max(0.2, gesture.scale * pinchDistance(event.touches) / Math.max(1, gesture.distance));
      const ratio = scale / gesture.scale;
      const imageCenterX = image.offsetLeft + image.offsetWidth / 2;
      const imageCenterY = image.offsetTop + image.offsetHeight / 2;
      state.scale = scale;
      state.x = center.x - imageCenterX - (gesture.center.x - imageCenterX - gesture.x) * ratio;
      state.y = center.y - imageCenterY - (gesture.center.y - imageCenterY - gesture.y) * ratio;
      if (scale <= 1) {
        state.scale = 1;
        state.x = 0;
        state.y = 0;
      }
      renderInlineZoom(image, state);
    } else if (event.touches.length === 1 && state.gesture.type === "pan") {
      event.preventDefault();
      const point = imagePoint(event.touches[0], frame);
      state.x = state.gesture.x + point.x - state.gesture.point.x;
      state.y = state.gesture.y + point.y - state.gesture.point.y;
      renderInlineZoom(image, state);
    }
  }, { passive: false });

  const finishImageGesture = event => {
    const image = event.target.closest(".video-frame img");
    const state = image && zoomStates.get(image);
    if (!state) return;
    if (event.touches.length === 1 && state.scale > 1.01) {
      state.gesture = { type: "pan", point: imagePoint(event.touches[0], image.parentElement), x: state.x, y: state.y };
    } else {
      state.gesture = null;
    }
  };
  feed.addEventListener("touchend", finishImageGesture);
  feed.addEventListener("touchcancel", finishImageGesture);

  feed.addEventListener("click", event => {
    if (!window.matchMedia("(hover: none)").matches) return;
    if (event.target.closest(".post-actions")) return;
    const card = event.target.closest(".clip-card");
    feed.querySelectorAll(".clip-card.is-actions-visible").forEach(item => {
      if (item !== card) item.classList.remove("is-actions-visible");
    });
    card?.classList.toggle("is-actions-visible");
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
    button.disabled = true;
    try {
      const response = await postForm(form);
      if (!response.ok) throw new Error("Post action failed");
      const result = await response.json();
      const post = form.closest(".clip-card");
      button.classList.toggle("is-active", result.favorite);
      if (!result.favorite && feed.dataset.favoriteFilter === "true") {
        window.location.reload();
      } else {
        button.disabled = false;
      }
    } catch {
      button.disabled = false;
    }
  });

  updateLayout(layout);
  updateScrollMode(scrollMode);

})();
