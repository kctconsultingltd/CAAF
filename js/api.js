(function () {
  "use strict";

  var API_BASE = window.location.hostname.includes("staging")
    ? "https://admin-staging.capitalasaforce.com/api"
    : "https://admin.capitalasaforce.com/api";

  // ─── Gallery lightbox state ───────────────────────────────────────────────
  var _eventGalleries = {};
  var _galleryImages = [];
  var _galleryIdx = 0;
  var GALLERY_MAX_DOTS = 12;

  // Prefer one of Strapi's generated sizes over the full-size original.
  function mediaUrl(media, size) {
    if (!media) return "";
    var f = media.formats && media.formats[size];
    return (f && f.url) || media.url || "";
  }

  function _galleryShowSlide(idx) {
    _galleryIdx =
      ((idx % _galleryImages.length) + _galleryImages.length) %
      _galleryImages.length;
    var img = document.getElementById("galleryImg");
    var counter = document.getElementById("galleryCounter");
    if (img) img.src = _galleryImages[_galleryIdx];
    if (counter)
      counter.textContent = _galleryIdx + 1 + " / " + _galleryImages.length;
    document.querySelectorAll(".gallery-dot").forEach(function (d, i) {
      d.classList.toggle("is-active", i === _galleryIdx);
    });
    if (_galleryImages.length > 1) {
      new Image().src =
        _galleryImages[(_galleryIdx + 1) % _galleryImages.length];
    }
  }

  window._galleryOpen = function (images) {
    _galleryImages = images;
    var dotsEl = document.getElementById("galleryDots");
    if (dotsEl) {
      dotsEl.innerHTML =
        images.length > 1 && images.length <= GALLERY_MAX_DOTS
          ? images
              .map(function (_, i) {
                return (
                  '<button class="gallery-dot" aria-label="Slide ' +
                  (i + 1) +
                  '"></button>'
                );
              })
              .join("")
          : "";
      dotsEl.querySelectorAll(".gallery-dot").forEach(function (d, i) {
        d.addEventListener("click", function () {
          _galleryShowSlide(i);
        });
      });
    }
    var single = images.length < 2;
    document
      .querySelectorAll(".gallery-prev, .gallery-next, #galleryCounter")
      .forEach(function (el) {
        el.hidden = single;
      });
    _galleryShowSlide(0);
    var lb = document.getElementById("galleryLightbox");
    if (lb) {
      lb.removeAttribute("hidden");
      document.body.style.overflow = "hidden";
    }
  };

  window._galleryClose = function () {
    var lb = document.getElementById("galleryLightbox");
    if (lb) {
      lb.setAttribute("hidden", "");
      document.body.style.overflow = "";
    }
    _galleryImages = [];
  };

  window._galleryPrev = function () {
    _galleryShowSlide(_galleryIdx - 1);
  };
  window._galleryNext = function () {
    _galleryShowSlide(_galleryIdx + 1);
  };

  document.addEventListener("keydown", function (e) {
    var lb = document.getElementById("galleryLightbox");
    if (!lb || lb.hidden) return;
    if (e.key === "Escape") window._galleryClose();
    if (e.key === "ArrowLeft") window._galleryPrev();
    if (e.key === "ArrowRight") window._galleryNext();
  });

  // A CMS cover that fails to load is removed rather than shown as a broken image.
  document.addEventListener(
    "error",
    function (e) {
      var t = e.target;
      if (t && t.tagName === "IMG" && t.classList.contains("cms-blog-img"))
        t.remove();
    },
    true,
  );

  document.addEventListener("click", function (e) {
    var card = e.target.closest && e.target.closest("[data-gallery-key]");
    if (!card) return;
    var key = card.getAttribute("data-gallery-key");
    if (_eventGalleries[key] && _eventGalleries[key].length) {
      window._galleryOpen(_eventGalleries[key]);
    }
  });

  // ─── Core fetch wrapper ───────────────────────────────────────────────────

  function apiFetch(path, options) {
    var opts = Object.assign(
      { headers: { "Content-Type": "application/json" } },
      options || {},
    );
    return fetch(API_BASE + path, opts).then(function (res) {
      return res.json().then(function (json) {
        if (!res.ok) {
          var msg =
            json && json.error && json.error.message
              ? json.error.message
              : "Request failed (" + res.status + ")";
          var err = new Error(msg);
          err.status = res.status;
          throw err;
        }
        return json;
      });
    });
  }

  // ─── DOM helpers ──────────────────────────────────────────────────────────

  function setLoading(el) {
    if (el) el.innerHTML = '<p class="cms-loading">Loading&hellip;</p>';
  }

  function setError(el, msg) {
    if (el) el.innerHTML = '<p class="cms-error">' + escHtml(msg) + "</p>";
  }

  function setStatus(el, msg, type) {
    if (!el) return;
    el.textContent = msg;
    el.className = "cms-status" + (type ? " cms-status--" + type : "");
  }

  function showConfirmModal(msg, type) {
    var existing = document.getElementById("cms-confirm-modal");
    if (existing) existing.remove();

    var modal = document.createElement("div");
    modal.id = "cms-confirm-modal";
    modal.className =
      "cms-confirm-modal cms-confirm-modal--" + (type || "info");
    modal.innerHTML =
      '<div class="cms-confirm-backdrop"></div>' +
      '<div class="cms-confirm-box">' +
      '<button class="cms-confirm-close" aria-label="Close">&times;</button>' +
      '<p class="cms-confirm-msg">' +
      escHtml(msg) +
      "</p>" +
      "</div>";

    document.body.appendChild(modal);

    var timer;
    function dismiss() {
      clearTimeout(timer);
      modal.classList.remove("cms-confirm--visible");
      setTimeout(function () {
        if (modal.parentNode) modal.remove();
      }, 300);
    }

    modal
      .querySelector(".cms-confirm-close")
      .addEventListener("click", dismiss);
    modal
      .querySelector(".cms-confirm-backdrop")
      .addEventListener("click", dismiss);

    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        modal.classList.add("cms-confirm--visible");
      });
    });

    timer = setTimeout(dismiss, 5000);
  }

  function formatNumberInput(input) {
    var raw = input.value.replace(/[^0-9]/g, "");
    input.value = raw ? Number(raw).toLocaleString("en-US") : "";
  }

  function parseFormattedNumber(val) {
    var raw = String(val || "").replace(/[^0-9]/g, "");
    return raw ? Number(raw) : null;
  }

  function escHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // ─── Team Members ─────────────────────────────────────────────────────────
  // Expected container: <div id="cms-team-list"></div>

  function renderTeamMember(member) {
    var imgUrl = member.image && member.image.url ? member.image.url : null;
    var avatar = imgUrl
      ? '<div class="team-avatar"><img src="' +
        escHtml(imgUrl) +
        '" alt="' +
        escHtml(member.name) +
        '" class="team-avatar-img" loading="lazy" /></div>'
      : '<div class="team-avatar"><div class="avatar-ring-2" aria-hidden="true"></div><div class="avatar-ring" aria-hidden="true"></div><span class="avatar-initials">' +
        escHtml(member.name.charAt(0)) +
        "</span></div>";
    var bio = member.bio ? escHtml(member.bio).replace(/\n/g, "<br>") : "";
    return (
      '<div class="team-card cms-team-card" data-id="' +
      escHtml(member.documentId) +
      '">' +
      avatar +
      '<div class="team-info">' +
      '<div class="team-name">' +
      escHtml(member.name) +
      "</div>" +
      '<div class="team-role">' +
      escHtml(member.role) +
      "</div>" +
      (bio
        ? '<div class="team-bio"><p class="bio-text">' +
          bio +
          "</p>" +
          '<button class="see-more-btn">See more</button></div>'
        : "") +
      "</div>" +
      "</div>"
    );
  }

  function loadTeamMembers() {
    var el = document.getElementById("cms-team-list");
    if (!el) return;
    setLoading(el);
    apiFetch("/team-members?populate=image&sort=order:asc")
      .then(function (json) {
        var items = json.data || [];
        if (!items.length) {
          el.innerHTML = "";
          return;
        }
        el.innerHTML = items.map(renderTeamMember).join("");
        // Wire up see-more toggles for dynamically added bios
        el.querySelectorAll(".see-more-btn").forEach(function (btn) {
          btn.addEventListener("click", function () {
            var bioText = btn.previousElementSibling;
            if (!bioText) return;
            var expanded = bioText.classList.toggle("expanded");
            btn.textContent = expanded ? "See less" : "See more";
          });
        });

        // Equalize card heights so buttons stay aligned while expansion only affects the clicked card
        var cards = Array.from(el.querySelectorAll(".cms-team-card"));
        if (cards.length > 1) {
          var maxH = Math.max.apply(
            null,
            cards.map(function (c) {
              return c.offsetHeight;
            }),
          );
          cards.forEach(function (c) {
            c.style.minHeight = maxH + "px";
          });
        }
      })
      .catch(function () {
        el.innerHTML = "";
      });
  }

  // ─── Featured Deals ───────────────────────────────────────────────────────
  // Expected container: <div id="cms-featured-deals"></div> inside <section id="deals" hidden>

  var _featuredDeals = [];

  function dealImage(deal) {
    return deal.image && deal.image.url ? deal.image.url : "";
  }

  function renderFeaturedDeal(deal, idx) {
    var imgSrc = dealImage(deal);
    return (
      '<div class="cms-blog-card deal-card" data-deal-idx="' +
      idx +
      '" role="button" tabindex="0" aria-label="View details: ' +
      escHtml(deal.title) +
      '">' +
      '<span class="deal-expand" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg></span>' +
      (imgSrc
        ? '<img src="' +
          escHtml(imgSrc) +
          '" alt="' +
          escHtml(deal.title) +
          '" class="cms-blog-img" loading="lazy" />'
        : "") +
      (deal.dealType
        ? '<span class="deal-type">' + escHtml(deal.dealType) + "</span>"
        : "") +
      '<span class="cms-blog-title">' +
      escHtml(deal.title) +
      "</span>" +
      (deal.amount
        ? '<div class="deal-amount">' + escHtml(deal.amount) + "</div>"
        : "") +
      (deal.description
        ? '<p class="cms-blog-desc deal-desc">' +
          escHtml(deal.description) +
          "</p>"
        : "") +
      '<div class="deal-cta-wrap"><a class="btn-gold deal-cta" href="#contact">Engage <span class="arrow" aria-hidden="true">&rarr;</span></a></div>' +
      "</div>"
    );
  }

  function openDealModal(deal) {
    if (document.getElementById("deal-modal-overlay")) return;
    var opener = document.activeElement;
    var imgSrc = dealImage(deal);
    var desc = deal.description
      ? escHtml(deal.description).replace(/\n/g, "<br>")
      : "";

    var overlay = document.createElement("div");
    overlay.id = "deal-modal-overlay";
    overlay.innerHTML =
      '<div id="deal-modal" role="dialog" aria-modal="true" aria-label="' +
      escHtml(deal.title) +
      '">' +
      '<button id="deal-modal-close" aria-label="Close">&times;</button>' +
      '<div class="deal-modal-scroll">' +
      (imgSrc
        ? '<img src="' +
          escHtml(imgSrc) +
          '" alt="' +
          escHtml(deal.title) +
          '" class="deal-modal-img" />'
        : "") +
      '<div class="deal-modal-body">' +
      (deal.dealType
        ? '<div class="deal-modal-meta"><span class="deal-type">' +
          escHtml(deal.dealType) +
          "</span></div>"
        : "") +
      '<h2 class="deal-modal-title">' +
      escHtml(deal.title) +
      "</h2>" +
      (deal.amount
        ? '<div class="deal-modal-amount">' + escHtml(deal.amount) + "</div>"
        : "") +
      (desc ? '<p class="deal-modal-desc">' + desc + "</p>" : "") +
      '<a class="btn-gold deal-modal-cta" href="#contact">Engage <span class="arrow" aria-hidden="true">&rarr;</span></a>' +
      "</div></div></div>";

    document.body.appendChild(overlay);
    document.body.style.overflow = "hidden";

    // Give the image as much room as the text allows: widen the image column
    // (side-by-side layout) or raise the image height (stacked layout) while
    // the content still fits without scrolling.
    var modal = overlay.querySelector("#deal-modal");
    var scroller = overlay.querySelector(".deal-modal-scroll");
    var modalImg = overlay.querySelector(".deal-modal-img");
    function fitImage() {
      if (!modalImg || !overlay.isConnected) return;
      var wide = window.matchMedia("(min-width: 768px)").matches;
      var prop = wide ? "--deal-img-w" : "--deal-img-h";
      var unit = wide ? "%" : "vh";
      var min = wide ? 36 : 38,
        max = wide ? 60 : 62,
        best = min;
      modal.style.removeProperty("--deal-img-w");
      modal.style.removeProperty("--deal-img-h");
      for (var v = min; v <= max; v += 2) {
        modal.style.setProperty(prop, v + unit);
        if (scroller.scrollHeight <= scroller.clientHeight + 1) best = v;
        else break;
      }
      modal.style.setProperty(prop, best + unit);
    }
    if (modalImg) {
      if (modalImg.complete && modalImg.naturalWidth) fitImage();
      else modalImg.addEventListener("load", fitImage);
    }
    window.addEventListener("resize", fitImage);

    function close() {
      overlay.remove();
      document.body.style.overflow = "";
      document.removeEventListener("keydown", onEsc);
      window.removeEventListener("resize", fitImage);
      if (opener && opener.focus) opener.focus({ preventScroll: true });
    }
    function onEsc(e) {
      if (e.key === "Escape") close();
    }
    overlay.addEventListener("click", function (e) {
      if (e.target === overlay) close();
    });
    overlay.querySelector("#deal-modal-close").addEventListener("click", close);
    overlay
      .querySelector(".deal-modal-cta")
      .addEventListener("click", function (e) {
        e.preventDefault();
        close();
        var contact = document.getElementById("contact");
        if (contact)
          contact.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    document.addEventListener("keydown", onEsc);
    overlay.querySelector("#deal-modal-close").focus();
  }

  function loadFeaturedDeals() {
    var el = document.getElementById("cms-featured-deals");
    var section = document.getElementById("deals");
    if (!el || !section) return;
    apiFetch("/featured-deals?populate=image&sort=order:asc")
      .then(function (json) {
        _featuredDeals = json.data || [];
        if (!_featuredDeals.length) return;
        el.innerHTML = _featuredDeals.map(renderFeaturedDeal).join("");
        section.hidden = false;
      })
      .catch(function () {});

    function openFromCard(card) {
      var deal = _featuredDeals[+card.getAttribute("data-deal-idx")];
      if (deal) openDealModal(deal);
    }
    el.addEventListener("click", function (e) {
      if (e.target.closest("a")) return; // Engage goes straight to Get in Touch
      var card = e.target.closest(".deal-card");
      if (card) openFromCard(card);
    });
    el.addEventListener("keydown", function (e) {
      if (
        (e.key === "Enter" || e.key === " ") &&
        e.target.classList.contains("deal-card")
      ) {
        e.preventDefault();
        openFromCard(e.target);
      }
    });
  }

  // ─── Blog Links ───────────────────────────────────────────────────────────
  // Expected container: <div id="cms-blog-list"></div>

  function renderBlogLink(link) {
    var imgSrc =
      (link.coverImage && link.coverImage.url) || link.coverImageUrl || "";
    var imgHtml = imgSrc
      ? '<img src="' +
        escHtml(imgSrc) +
        '" alt="' +
        escHtml(link.title) +
        '" class="cms-blog-img" loading="lazy" />'
      : "";
    return (
      '<a href="' +
      escHtml(link.url) +
      '" target="_blank" rel="noopener noreferrer" ' +
      'class="cms-blog-card" data-id="' +
      escHtml(link.documentId) +
      '">' +
      imgHtml +
      '<span class="cms-blog-title">' +
      escHtml(link.title) +
      "</span>" +
      (link.description
        ? '<p class="cms-blog-desc">' + escHtml(link.description) + "</p>"
        : "") +
      "</a>"
    );
  }

  function sortByPostDateDesc(items) {
    items.sort(function (a, b) {
      var da = a.postDate ? new Date(a.postDate).getTime() : -Infinity;
      var db = b.postDate ? new Date(b.postDate).getTime() : -Infinity;
      return db - da;
    });
  }

  function loadBlogLinks() {
    var el = document.getElementById("cms-blog-list");
    if (!el) return;
    setLoading(el);
    apiFetch(
      "/blog-links?populate=coverImage&fields[0]=title&fields[1]=url&fields[2]=description&fields[3]=postDate&fields[4]=coverImageUrl&sort=postDate:desc&pagination[pageSize]=100",
    )
      .then(function (json) {
        var items = json.data || [];
        if (!items.length) {
          el.innerHTML = "";
          return;
        }
        sortByPostDateDesc(items);
        var rotateIndex = 0;
        function renderWindow() {
          var window = [];
          for (var i = 0; i < 3 && i < items.length; i++) {
            window.push(items[(rotateIndex + i) % items.length]);
          }
          el.innerHTML = window.map(renderBlogLink).join("");
        }
        renderWindow();
        if (items.length > 3) {
          var wrap = document.getElementById("cms-blog-more-wrap");
          if (wrap) wrap.hidden = false;
          setInterval(function () {
            el.style.opacity = "0";
            setTimeout(function () {
              rotateIndex = (rotateIndex + 1) % items.length;
              renderWindow();
              el.style.opacity = "1";
            }, 300);
          }, 8000);
        }
      })
      .catch(function () {
        el.innerHTML = "";
      });
  }

  function loadBlogPage() {
    var el = document.getElementById("cms-blog-page-list");
    if (!el) return;
    setLoading(el);
    apiFetch(
      "/blog-links?populate=coverImage&fields[0]=title&fields[1]=url&fields[2]=description&fields[3]=postDate&fields[4]=coverImageUrl&sort=postDate:desc&pagination[pageSize]=100",
    )
      .then(function (json) {
        var items = json.data || [];
        if (!items.length) {
          el.innerHTML = '<p style="color:var(--muted)">No posts yet.</p>';
          return;
        }
        sortByPostDateDesc(items);
        el.innerHTML = items.map(renderBlogLink).join("");
      })
      .catch(function () {
        el.innerHTML = "";
      });
  }

  // ─── Research tabs (Insights | Resources), driven by the URL hash ─────────

  function initResearchTabs() {
    var tabs = Array.prototype.slice.call(
      document.querySelectorAll(".research-tab"),
    );
    if (!tabs.length) return;
    var intro = document.getElementById("researchIntro");

    var current = null;
    function show(name) {
      var changed = name !== current;
      current = name;
      tabs.forEach(function (tab) {
        var on = tab.getAttribute("data-tab") === name;
        tab.setAttribute("aria-selected", on ? "true" : "false");
        tab.tabIndex = on ? 0 : -1;
        document.getElementById(tab.getAttribute("aria-controls")).hidden = !on;
      });
      if (intro && intro.getAttribute("data-" + name)) {
        intro.textContent = intro.getAttribute("data-" + name);
      }
      if (changed && name === "resources") maybeAskSubscriber();
    }
    function fromHash() {
      show(location.hash === "#resources" ? "resources" : "insights");
    }

    tabs.forEach(function (tab, i) {
      tab.addEventListener("click", function () {
        location.hash = tab.getAttribute("data-tab");
      });
      tab.addEventListener("keydown", function (e) {
        var step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        var next = tabs[(i + step + tabs.length) % tabs.length];
        next.focus();
        next.click();
      });
    });
    window.addEventListener("hashchange", fromHash);
    fromHash();
  }

  // ─── Resources (books) ────────────────────────────────────────────────────
  // Every book is emailed as a PDF (which proves the address is real). Free
  // books go to anyone. Paid books with a USD price are bought by card through
  // Stripe Checkout and emailed once the payment clears; others link out to
  // buyUrl. Paid books are free for Substack subscribers once their email is
  // verified in the subscriber pop-up.
  // Expected container: <div id="cms-resources-list"></div>

  var _resources = [];
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  var RESOURCE_EMAIL_KEY = "caaf_resource_email";
  var SUBSCRIBER_KEY = "caaf_subscriber_email";

  function readStore(key) {
    try {
      return localStorage.getItem(key) || "";
    } catch (e) {
      return "";
    }
  }
  function writeStore(key, value) {
    try {
      if (value) localStorage.setItem(key, value);
      else localStorage.removeItem(key);
    } catch (e) {}
  }

  function subscriberEmail() {
    return readStore(SUBSCRIBER_KEY);
  }

  function emailForm(idx) {
    var id = "res-email-" + idx;
    return (
      '<form class="resource-form" id="res-form-' +
      idx +
      '" data-idx="' +
      idx +
      '" novalidate hidden>' +
      '<label class="resource-label" for="' +
      id +
      '">Email the PDF to</label>' +
      '<div class="resource-row">' +
      '<input class="resource-input" id="' +
      id +
      '" type="email" name="email" autocomplete="email" inputmode="email" placeholder="name@example.com" required value="' +
      escHtml(subscriberEmail() || readStore(RESOURCE_EMAIL_KEY)) +
      '" />' +
      '<button type="submit" class="btn-gold resource-submit">Send</button>' +
      "</div>" +
      '<p class="resource-consent">We\'ll send the PDF to this address and may email occasional updates. Unsubscribe any time.</p>' +
      '<p class="resource-status" role="status" aria-live="polite"></p>' +
      "</form>"
    );
  }

  function renderResource(res, idx) {
    var cover = mediaUrl(res.cover, "medium");
    var paid = res.access === "paid";
    var unlocked = paid && !!subscriberEmail();
    var price = priceLabel(res) ? " · " + escHtml(priceLabel(res)) : "";
    var buyable = canBuy(res);
    var getButton = function (label) {
      return (
        '<button type="button" class="btn-gold resource-cta resource-get" aria-expanded="false" aria-controls="res-form-' +
        idx +
        '">' +
        label +
        "</button>" +
        emailForm(idx)
      );
    };

    var badge, action;
    if (!paid) {
      badge = '<span class="resource-badge">Free</span>';
      action = getButton("Get free copy");
    } else if (unlocked) {
      badge =
        '<span class="resource-badge resource-badge--sub">Free for paid subscribers</span>';
      action =
        getButton("Get your copy") +
        (buyable
          ? '<button type="button" class="resource-text-link resource-buy">Or buy it' +
            price +
            "</button>" +
            '<p class="resource-status" role="status" aria-live="polite"></p>'
          : res.buyUrl
          ? '<a class="resource-text-link" href="' +
            escHtml(res.buyUrl) +
            '" target="_blank" rel="noopener noreferrer">Or buy it' +
            price +
            "</a>"
          : "");
    } else {
      badge =
        '<span class="resource-badge resource-badge--paid">Paid' +
        price +
        "</span>";
      action =
        (buyable
          ? '<button type="button" class="btn-gold resource-cta resource-buy">Buy' +
            price +
            ' <span class="arrow" aria-hidden="true">&rarr;</span></button>' +
            '<p class="resource-status" role="status" aria-live="polite"></p>'
          : res.buyUrl
          ? '<a class="btn-gold resource-cta" href="' +
            escHtml(res.buyUrl) +
            '" target="_blank" rel="noopener noreferrer">Buy' +
            price +
            ' <span class="arrow" aria-hidden="true">&rarr;</span></a>'
          : "") +
        '<button type="button" class="resource-text-link resource-unlock">' +
        (buyable || res.buyUrl
          ? "Or get it free as a paid Substack subscriber"
          : "Free for paid Substack subscribers") +
        "</button>";
    }

    return (
      '<article class="cms-blog-card resource-card" data-idx="' +
      idx +
      '">' +
      (cover
        ? '<div class="resource-cover"><img src="' +
          escHtml(cover) +
          '" alt="Cover of ' +
          escHtml(res.title) +
          '" loading="lazy" /></div>'
        : '<div class="resource-cover" aria-hidden="true"><span class="resource-cover-blank">' +
          escHtml(res.title) +
          "</span></div>") +
      badge +
      '<h3 class="cms-blog-title resource-title">' +
      escHtml(res.title) +
      "</h3>" +
      (res.author
        ? '<p class="resource-author">' + escHtml(res.author) + "</p>"
        : "") +
      (res.description
        ? '<p class="cms-blog-desc resource-desc">' +
          escHtml(res.description) +
          "</p>"
        : "") +
      '<div class="resource-action">' +
      action +
      "</div>" +
      "</article>"
    );
  }

  // A USD price set in the CMS means the book can be bought here by card.
  function canBuy(res) {
    return res.access === "paid" && Number(res.priceUsd) >= 0.5;
  }
  function priceLabel(res) {
    var n = Number(res.priceUsd);
    if (canBuy(res)) return "$" + (n % 1 ? n.toFixed(2) : String(n));
    return res.price || "";
  }

  // Sends the buyer to Stripe Checkout for this book.
  function startCheckout(btn) {
    var card = btn.closest(".resource-card");
    var res = _resources[+card.getAttribute("data-idx")];
    var status = card.querySelector(".resource-action .resource-status");
    var label = btn.innerHTML;
    btn.disabled = true;
    btn.textContent = "Opening secure checkout…";
    if (status) {
      status.className = "resource-status";
      status.textContent = "";
    }
    apiFetch("/resources/" + encodeURIComponent(res.documentId) + "/checkout", {
      method: "POST",
      body: JSON.stringify({}),
    })
      .then(function (json) {
        if (!json || !json.url) throw new Error();
        window.location.href = json.url;
      })
      .catch(function (err) {
        btn.disabled = false;
        btn.innerHTML = label;
        if (status) {
          status.classList.add("is-error");
          status.textContent =
            (err && err.message) || "We couldn't open the payment page. Try again in a minute.";
        }
      });
  }

  function renderResourceList() {
    var el = document.getElementById("cms-resources-list");
    if (!el) return;
    el.innerHTML = _resources.length
      ? _resources.map(renderResource).join("")
      : '<p class="resource-empty">Resources are coming soon.</p>';
    renderSubscriberBar();
  }

  function renderSubscriberBar() {
    var bar = document.getElementById("subscriberBar");
    if (!bar) return;
    var email = subscriberEmail();
    bar.hidden = false;
    bar.innerHTML = email
      ? '<span class="subscriber-bar-text"><span class="subscriber-bar-dot" aria-hidden="true"></span>Every book is free for <strong>' +
        escHtml(email) +
        "</strong></span>" +
        '<button type="button" class="subscriber-bar-btn" data-sub-action="forget">Not you?</button>'
      : '<span class="subscriber-bar-text">Paid subscribers to Capital As A Force on Substack get every book free.</span>' +
        '<button type="button" class="subscriber-bar-btn" data-sub-action="open">Unlock with my email</button>';
  }

  function submitResourceForm(form) {
    var res = _resources[+form.getAttribute("data-idx")];
    var input = form.querySelector(".resource-input");
    var btn = form.querySelector(".resource-submit");
    var status = form.querySelector(".resource-status");
    var email = input.value.trim();

    status.className = "resource-status";
    if (!EMAIL_RE.test(email)) {
      input.setAttribute("aria-invalid", "true");
      status.classList.add("is-error");
      status.textContent = "Enter a valid email, like name@example.com.";
      input.focus();
      return;
    }
    input.removeAttribute("aria-invalid");
    btn.disabled = true;
    btn.textContent = "Sending…";
    status.textContent = "";

    apiFetch("/resources/" + encodeURIComponent(res.documentId) + "/download", {
      method: "POST",
      body: JSON.stringify({ email: email }),
    })
      .then(function () {
        writeStore(RESOURCE_EMAIL_KEY, email);
        var action = form.closest(".resource-action");
        action.innerHTML =
          '<p class="resource-done" role="status" tabindex="-1">' +
          '<span class="resource-done-title">Sent. Check your inbox.</span>' +
          "<span>We emailed <strong>" +
          escHtml(res.title) +
          "</strong> to " +
          escHtml(email) +
          ". It can take a minute; if it isn't there, look in spam or promotions.</span>" +
          "</p>";
        action.querySelector(".resource-done").focus();
      })
      .catch(function (err) {
        btn.disabled = false;
        btn.textContent = "Send";
        status.classList.add("is-error");
        if (err && err.status === 403) {
          // This email isn't (or is no longer) a paid subscriber: re-lock the
          // cards, then show the message on the book that was requested.
          if (subscriberEmail()) {
            writeStore(SUBSCRIBER_KEY, "");
            renderResourceList();
            var card = document.querySelectorAll(".resource-card")[
              +form.getAttribute("data-idx")
            ];
            var action = card && card.querySelector(".resource-action");
            if (!action) return;
            action.insertAdjacentHTML(
              "beforeend",
              '<p class="resource-status is-error" role="status"></p>',
            );
            status = action.lastElementChild;
          }
          status.innerHTML =
            "This book is free for paid Substack subscribers, and that email isn't one yet. " +
            '<button type="button" class="resource-inline-link resource-unlock">Check my subscription</button>';
          return;
        }
        status.textContent =
          (err && err.message) || "Something went wrong. Please try again.";
      });
  }

  function loadResources() {
    var el = document.getElementById("cms-resources-list");
    if (!el) return;
    setLoading(el);
    apiFetch(
      "/resources?populate=cover&sort=order:asc&pagination[pageSize]=100",
    )
      .then(function (json) {
        _resources = json.data || [];
        renderResourceList();
      })
      .catch(function () {
        el.innerHTML =
          '<p class="resource-empty">Resources could not be loaded. Please refresh the page.</p>';
      });

    el.addEventListener("click", function (e) {
      var buyBtn = e.target.closest(".resource-buy");
      if (buyBtn) {
        startCheckout(buyBtn);
        return;
      }
      var unlockBtn = e.target.closest(".resource-unlock");
      if (unlockBtn) {
        openSubscriberDialog(unlockBtn);
        return;
      }
      var get = e.target.closest(".resource-get");
      if (!get) return;
      var form = document.getElementById(get.getAttribute("aria-controls"));
      get.hidden = true;
      get.setAttribute("aria-expanded", "true");
      form.hidden = false;
      form.querySelector(".resource-input").focus();
    });
    el.addEventListener("submit", function (e) {
      if (!e.target.classList.contains("resource-form")) return;
      e.preventDefault();
      submitResourceForm(e.target);
    });

    var bar = document.getElementById("subscriberBar");
    if (bar) {
      bar.addEventListener("click", function (e) {
        var btn = e.target.closest("[data-sub-action]");
        if (!btn) return;
        if (btn.getAttribute("data-sub-action") === "forget") {
          writeStore(SUBSCRIBER_KEY, "");
          renderResourceList();
          var open = bar.querySelector('[data-sub-action="open"]');
          if (open) open.focus();
        } else {
          openSubscriberDialog(btn);
        }
      });
    }
    initSubscriberDialog();
    handleCheckoutReturn();
  }

  // ─── Back from Stripe Checkout ────────────────────────────────────────────
  // Stripe returns buyers to /blog?order=<session>#resources (paid) or
  // /blog?checkout=cancelled#resources. A paid order is confirmed in a dialog
  // that follows the email going out.

  function handleCheckoutReturn() {
    var params = new URLSearchParams(location.search);
    var session = params.get("order");
    var cancelled = params.get("checkout") === "cancelled";
    if (!session && !cancelled) return;
    // Drop the query so a refresh or a shared link doesn't repeat this.
    history.replaceState(null, "", location.pathname + "#resources");

    if (cancelled) {
      var list = document.getElementById("cms-resources-list");
      if (list) {
        list.insertAdjacentHTML(
          "beforebegin",
          '<p class="resource-notice" role="status">Checkout cancelled. You weren\'t charged.</p>',
        );
      }
      return;
    }
    if (/^cs_(test|live)_[A-Za-z0-9]+$/.test(session)) showOrderStatus(session);
  }

  function showOrderStatus(session) {
    var dlg = document.getElementById("orderDialog");
    if (!dlg || typeof dlg.showModal !== "function") return;
    var title = dlg.querySelector("#orderTitle");
    var lead = dlg.querySelector("#orderLead");
    var CONTACT =
      ' Questions? Email <a href="mailto:info@capitalasaforce.com">info@capitalasaforce.com</a>.';

    function book(o) {
      return "<strong>" + escHtml(o.title || "your book") + "</strong>";
    }
    function to(o) {
      return o.email ? " to <strong>" + escHtml(o.email) + "</strong>" : "";
    }
    function render(state, o) {
      o = o || {};
      if (state === "sent") {
        title.textContent = "Your book is on its way";
        lead.innerHTML =
          "We emailed " + book(o) + to(o) +
          ". It can take a minute; if it isn't there, look in spam or promotions. Stripe sends your receipt separately.";
      } else if (state === "send_failed") {
        title.textContent = "Payment received";
        lead.innerHTML =
          "Your payment went through, but the email with " + book(o) +
          " didn't send. We've been alerted and will get it to you shortly." + CONTACT;
      } else if (state === "slow") {
        title.textContent = "Confirming your payment";
        lead.innerHTML =
          "Stripe hasn't confirmed the payment yet. When it does, we'll email " + book(o) +
          to(o) + " automatically; you don't need to do anything." + CONTACT;
      } else if (state === "unknown") {
        title.textContent = "We couldn't find that order";
        lead.innerHTML = "If you were charged, we'll make it right." + CONTACT;
      } else {
        title.textContent = "Payment received";
        lead.innerHTML = "Thank you. We're emailing " + book(o) + to(o) + " now…";
      }
    }

    dlg.querySelectorAll("[data-order-close]").forEach(function (b) {
      b.addEventListener("click", function () {
        dlg.close();
      });
    });
    dlg.addEventListener("click", function (e) {
      if (e.target === dlg) dlg.close();
    });
    dlg.addEventListener("close", function () {
      document.documentElement.classList.remove("sub-dialog-open");
    });

    render("checking");
    document.documentElement.classList.add("sub-dialog-open");
    dlg.showModal();

    var tries = 0;
    (function poll() {
      apiFetch("/book-orders/status?session_id=" + encodeURIComponent(session))
        .then(function (o) {
          if (o.status === "sent" || o.status === "send_failed") return render(o.status, o);
          if (++tries >= 15) return render("slow", o);
          render("checking", o);
          setTimeout(poll, 2000);
        })
        .catch(function (err) {
          if (err && (err.status === 404 || err.status === 400)) return render("unknown");
          if (++tries >= 15) return render("slow");
          setTimeout(poll, 2000);
        });
    })();
  }

  // ─── Substack subscriber pop-up ───────────────────────────────────────────
  // Shown every time the Resources tab opens, unless this device has already
  // verified a subscriber email.

  var _subDialog = null;
  var _subReturnFocus = null;

  function initSubscriberDialog() {
    var dlg = document.getElementById("subscriberDialog");
    if (!dlg || typeof dlg.showModal !== "function") return;
    _subDialog = dlg;
    var form = dlg.querySelector("#subCheckForm");
    var input = dlg.querySelector("#subEmail");
    var btn = dlg.querySelector("#subCheckBtn");
    var status = dlg.querySelector("#subStatus");
    var notFound = dlg.querySelector("#subNotFound");
    var notFoundText = dlg.querySelector("#subNotFoundText");
    var plansLink = dlg.querySelector("#subPlansLink");

    function say(msg, kind) {
      status.textContent = msg || "";
      status.className = "sub-status" + (kind ? " is-" + kind : "");
    }

    function unlock(email) {
      writeStore(SUBSCRIBER_KEY, email);
      writeStore(RESOURCE_EMAIL_KEY, email);
      dlg.querySelector("#subDoneEmail").textContent = email;
      dlg.setAttribute("data-state", "done");
      renderResourceList();
      dlg.querySelector("#subDoneBtn").focus();
    }

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var email = input.value.trim().toLowerCase();
      notFound.hidden = true;
      if (!EMAIL_RE.test(email)) {
        input.setAttribute("aria-invalid", "true");
        say("Enter a valid email, like name@example.com.", "error");
        input.focus();
        return;
      }
      input.removeAttribute("aria-invalid");
      btn.disabled = true;
      btn.textContent = "Checking…";
      say("");
      apiFetch("/substack-subscribers/check", {
        method: "POST",
        body: JSON.stringify({ email: email }),
      })
        .then(function (json) {
          if (json.subscribed) return unlock(email);
          // Free-plan subscribers are asked to upgrade; everyone else to subscribe.
          var onFree = json.plan === "free";
          notFoundText.innerHTML =
            "<strong>" +
            escHtml(email) +
            "</strong> " +
            (onFree
              ? "is on the free plan. Books are free for paid subscribers, so upgrading unlocks all of them."
              : "isn't a paid subscriber yet. A paid subscription unlocks every book.");
          plansLink.textContent = onFree ? "Upgrade on Substack" : "See paid plans";
          notFound.hidden = false;
          plansLink.focus();
        })
        .catch(function (err) {
          say(
            (err && err.message) || "Something went wrong. Please try again.",
            "error",
          );
        })
        .then(function () {
          btn.disabled = false;
          btn.textContent = "Check";
        });
    });

    dlg.querySelector("#subRetryBtn").addEventListener("click", function () {
      notFound.hidden = true;
      input.select();
      input.focus();
    });
    dlg.querySelectorAll("[data-sub-close]").forEach(function (b) {
      b.addEventListener("click", function () {
        dlg.close();
      });
    });
    // A click on the dimmed backdrop (the dialog element itself) closes it.
    dlg.addEventListener("click", function (e) {
      if (e.target === dlg) dlg.close();
    });
    dlg.addEventListener("close", function () {
      document.documentElement.classList.remove("sub-dialog-open");
      var back = _subReturnFocus;
      _subReturnFocus = null;
      if (back && document.contains(back)) back.focus();
    });
  }

  function openSubscriberDialog(returnFocusTo) {
    var dlg = _subDialog;
    if (!dlg || dlg.open) return;
    dlg.setAttribute("data-state", "ask");
    dlg.querySelector("#subNotFound").hidden = true;
    var status = dlg.querySelector("#subStatus");
    status.textContent = "";
    status.className = "sub-status";
    var input = dlg.querySelector("#subEmail");
    input.removeAttribute("aria-invalid");
    if (!input.value) input.value = readStore(RESOURCE_EMAIL_KEY);
    _subReturnFocus = returnFocusTo || document.activeElement;
    document.documentElement.classList.add("sub-dialog-open");
    dlg.showModal();
    input.focus();
  }

  // Called by the Research tabs whenever Resources becomes the active tab.
  function maybeAskSubscriber() {
    if (subscriberEmail()) return;
    if (/[?&](order|checkout)=/.test(location.search)) return;
    // A short pause lets the tab switch land before the pop-up appears.
    setTimeout(function () {
      var panel = document.getElementById("panel-resources");
      if (panel && !panel.hidden && !subscriberEmail() && !document.querySelector("dialog[open]")) {
        openSubscriberDialog(document.getElementById("tab-resources"));
      }
    }, 350);
  }

  // ─── Deals & Investor Interest (commented out — not live yet) ────────────
  /*

  function renderDeal(deal, opts) {
    var preview = opts && opts.previewMode;
    var card =
      '<div class="cms-deal-card" data-id="' +
      escHtml(deal.documentId) +
      '">' +
      '<div class="cms-deal-header">' +
      '<h3 class="cms-deal-name">' +
      escHtml(deal.businessName) +
      "</h3>" +
      '<span class="cms-deal-industry">' +
      escHtml(deal.industry) +
      "</span>" +
      "</div>" +
      (deal.fundingRequired != null
        ? '<p class="cms-deal-funding">Funding Required: $' +
          Number(deal.fundingRequired).toLocaleString() +
          "</p>"
        : "") +
      (deal.description
        ? '<p class="cms-deal-desc">' + escHtml(deal.description) + "</p>"
        : "") +
      (preview
        ? ""
        : '<button class="btn-gold cms-invest-btn" ' +
          'data-deal-id="' +
          escHtml(deal.documentId) +
          '" ' +
          'data-deal-name="' +
          escHtml(deal.businessName) +
          '">' +
          "Express Interest" +
          "</button>") +
      "</div>";
    return card;
  }

  // ─── Index.html: rotating 3-card preview ─────────────────────────────────

  var _previewPool = [];
  var _previewTimer = null;

  function pickPreviewDeals() {
    var el = document.getElementById("cms-deals-preview");
    if (!el || !_previewPool.length) return;
    var shuffled = _previewPool.slice().sort(function () { return Math.random() - 0.5; });
    var three = shuffled.slice(0, Math.min(3, shuffled.length));
    el.style.opacity = "0";
    setTimeout(function () {
      el.innerHTML = three.map(function (d) { return renderDeal(d, { previewMode: true }); }).join("");
      el.style.opacity = "1";
    }, 300);
  }

  function loadDealsPreview() {
    var el = document.getElementById("cms-deals-preview");
    if (!el) return;
    setLoading(el);
    apiFetch("/deals?filters[reviewStatus]=approved&pagination[pageSize]=50")
      .then(function (json) {
        _previewPool = json.data || [];
        if (!_previewPool.length) { el.innerHTML = ""; return; }
        pickPreviewDeals();
        if (_previewTimer) clearInterval(_previewTimer);
        _previewTimer = setInterval(pickPreviewDeals, 30000);
      })
      .catch(function () { el.innerHTML = ""; });
  }

  // ─── Deals.html: paginated list with industry filter ──────────────────────

  var _dealsPage = 1;
  var _dealsTotalPages = 1;
  var _dealsIndustry = "";

  function loadDealsPage(reset) {
    var el = document.getElementById("cms-deals-list");
    var loadMoreBtn = document.getElementById("deals-load-more");
    var countEl = document.getElementById("deals-result-count");
    if (!el) return;

    if (reset) {
      _dealsPage = 1;
      var filterSelect = document.getElementById("deals-industry-filter");
      _dealsIndustry = filterSelect ? filterSelect.value : "";
      setLoading(el);
    }

    var qs =
      "/deals?filters[reviewStatus]=approved" +
      "&pagination[page]=" +
      _dealsPage +
      "&pagination[pageSize]=9";
    if (_dealsIndustry)
      qs += "&filters[industry][$eq]=" + encodeURIComponent(_dealsIndustry);

    apiFetch(qs)
      .then(function (json) {
        var items = json.data || [];
        var meta = json.meta && json.meta.pagination;
        _dealsTotalPages = meta ? meta.pageCount : 1;

        if (reset) el.innerHTML = "";

        if (!items.length && reset) {
          el.innerHTML = '<p style="color:var(--muted)">No deals found.</p>';
          if (loadMoreBtn) loadMoreBtn.hidden = true;
          if (countEl) countEl.textContent = "";
          return;
        }

        el.insertAdjacentHTML(
          "beforeend",
          items
            .map(function (d) {
              return renderDeal(d);
            })
            .join(""),
        );

        el.querySelectorAll(".cms-invest-btn:not([data-wired])").forEach(
          function (btn) {
            btn.dataset.wired = "1";
            btn.addEventListener("click", function () {
              openInvestorForm(btn.dataset.dealId, btn.dataset.dealName);
            });
          },
        );

        if (countEl && meta) {
          countEl.textContent =
            meta.total + " deal" + (meta.total !== 1 ? "s" : "");
        }
        if (loadMoreBtn) loadMoreBtn.hidden = _dealsPage >= _dealsTotalPages;
      })
      .catch(function () {
        if (reset) el.innerHTML = '<p style="color:var(--muted)">No deals available at this time.</p>';
      });
  }

  function loadIndustryFilter() {
    apiFetch(
      "/deals?filters[reviewStatus]=approved&fields[0]=industry&pagination[pageSize]=200",
    ).then(function (json) {
      var seen = {};
      (json.data || []).forEach(function (d) {
        if (d.industry) seen[d.industry] = 1;
      });
      var select = document.getElementById("deals-industry-filter");
      if (!select) return;
      Object.keys(seen)
        .sort()
        .forEach(function (ind) {
          var opt = document.createElement("option");
          opt.value = ind;
          opt.textContent = ind;
          select.appendChild(opt);
        });
    });
  }

  // ─── Deal Submission Form ─────────────────────────────────────────────────
  // Expected form:  <form id="cms-deal-form"> ... </form>
  // Required inputs (name attr): businessName, industry, contactEmail, description
  // Optional inputs (name attr): revenue, fundingNeeded

  function handleDealSubmit(e) {
    e.preventDefault();
    var form = e.target;
    var btn = form.querySelector('[type="submit"]');
    var originalLabel = btn ? btn.textContent : "";

    if (btn) {
      btn.disabled = true;
      btn.textContent = "Submitting…";
    }

    var emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    var contactEmail = form.contactEmail.value.trim();
    var description = form.description && form.description.value.trim();

    if (!contactEmail || !emailRe.test(contactEmail)) {
      showConfirmModal("Please enter a valid email address.", "error");
      if (btn) {
        btn.disabled = false;
        btn.textContent = originalLabel;
      }
      return;
    }
    if (!description) {
      showConfirmModal("Please provide a business description.", "error");
      if (btn) {
        btn.disabled = false;
        btn.textContent = originalLabel;
      }
      return;
    }

    var phoneCode = form.phoneCode ? form.phoneCode.value : "";
    var phoneNum = form.phone ? form.phone.value.trim() : "";
    var body = {
      businessName: form.businessName.value.trim(),
      industry: form.industry.value.trim(),
      contactEmail: contactEmail,
      phone: phoneNum ? phoneCode + " " + phoneNum : null,
      revenue: parseFormattedNumber(form.revenue && form.revenue.value),
      fundingNeeded: parseFormattedNumber(
        form.fundingNeeded && form.fundingNeeded.value,
      ),
      description: description,
    };

    apiFetch("/deal-submissions", {
      method: "POST",
      body: JSON.stringify(body),
    })
      .then(function (json) {
        showConfirmModal(json.message || "Submission received.", "success");
        form.reset();
        var biz = body.businessName;
        var lines = [
          "Business: " + biz,
          "Industry: " + body.industry,
          "Contact: " + body.contactEmail,
          body.phone ? "Phone: " + body.phone : null,
          body.revenue != null
            ? "Revenue: $" + Number(body.revenue).toLocaleString()
            : null,
          body.fundingNeeded != null
            ? "Funding Required: $" +
              Number(body.fundingNeeded).toLocaleString()
            : null,
          body.description ? "\nDescription:\n" + body.description : null,
        ]
          .filter(Boolean)
          .join("\n");
        sendEmail(
          "New Deal Submission: " + biz,
          "A new deal submission has been received.\n\n" + lines + "\n\nLog in to the admin panel to review."
        );
      })
      .catch(function (err) {
        showConfirmModal(err.message, "error");
      })
      .finally(function () {
        if (btn) {
          btn.disabled = false;
          btn.textContent = originalLabel;
        }
      });
  }

  // ─── Investor Interest Modal ──────────────────────────────────────────────
  // Expected modal:      <div id="investor-modal"> ... </div>
  // Expected deal label: <span id="cms-investor-deal-name"></span>
  // Expected form:       <form id="cms-investor-form"> ... </form>
  // Required inputs (name attr): investorName, email, dealId (hidden)
  // Optional inputs (name attr): phone, investmentRange, notes

  function closeInvestorModal() {
    var modal = document.getElementById("investor-modal");
    if (!modal) return;
    modal.classList.remove("investor-modal--open");
    setTimeout(function () {
      modal.hidden = true;
    }, 280);
    document.body.style.overflow = "";
  }

  function openInvestorForm(dealId, dealName) {
    var modal = document.getElementById("investor-modal");
    var form = document.getElementById("cms-investor-form");
    if (!modal || !form) return;

    var dealIdInput = form.querySelector('[name="dealId"]');
    var dealNameSpan = document.getElementById("cms-investor-deal-name");

    form.reset();
    if (dealIdInput) dealIdInput.value = dealId;
    if (dealNameSpan) dealNameSpan.textContent = dealName;

    modal.hidden = false;
    requestAnimationFrame(function () {
      modal.classList.add("investor-modal--open");
    });
    document.body.style.overflow = "hidden";

    // Focus first input for accessibility
    var firstInput = form.querySelector('input:not([type="hidden"])');
    if (firstInput)
      setTimeout(function () {
        firstInput.focus();
      }, 50);
  }

  function handleInvestorSubmit(e) {
    e.preventDefault();
    var form = e.target;
    var btn = form.querySelector('[type="submit"]');
    var originalLabel = btn ? btn.textContent : "";

    if (btn) {
      btn.disabled = true;
      btn.textContent = "Submitting…";
    }

    var emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    var email = form.email.value.trim();
    if (!email || !emailRe.test(email)) {
      showConfirmModal("Please enter a valid email address.", "error");
      if (btn) {
        btn.disabled = false;
        btn.textContent = originalLabel;
      }
      return;
    }

    var phoneCode = form.phoneCode ? form.phoneCode.value : "";
    var phoneNum = form.phone ? form.phone.value.trim() : "";
    var body = {
      investorName: form.investorName.value.trim(),
      email: email,
      phone: phoneNum ? phoneCode + " " + phoneNum : null,
      dealId: form.dealId.value,
      investmentRange:
        (form.investmentRange && form.investmentRange.value.trim()) || null,
      notes: (form.notes && form.notes.value.trim()) || null,
    };

    apiFetch("/investor-interests", {
      method: "POST",
      body: JSON.stringify(body),
    })
      .then(function (json) {
        showConfirmModal(json.message || "Interest submitted.", "success");
        form.reset();
        closeInvestorModal();
        var inv = body.investorName;
        var dealName = document.getElementById("cms-investor-deal-name");
        var deal = dealName ? dealName.textContent : body.dealId;
        var lines = [
          "Investor: " + inv,
          "Email: " + body.email,
          body.phone ? "Phone: " + body.phone : null,
          "Deal: " + deal,
          body.investmentRange
            ? "Investment Range: " + body.investmentRange
            : null,
          body.notes ? "\nNotes:\n" + body.notes : null,
        ]
          .filter(Boolean)
          .join("\n");
        sendEmail(
          "New Investor Interest: " + inv + " → " + deal,
          "A new investor has expressed interest.\n\n" + lines + "\n\nLog in to the admin panel to review."
        );
      })
      .catch(function (err) {
        showConfirmModal(err.message, "error");
      })
      .finally(function () {
        if (btn) {
          btn.disabled = false;
          btn.textContent = originalLabel;
        }
      });
  }

  */ // end deals & investor interest

  // ─── Events ───────────────────────────────────────────────────────────────

  function formatEventDate(iso) {
    if (!iso) return "";
    return new Date(iso).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  }

  function isImageUrl(url) {
    return /\.(png|jpe?g|webp|gif|avif)(\?|#|$)/i.test(url || "");
  }

  function renderEvent(evt) {
    var imgSrc = mediaUrl(evt.coverImage, "medium") || evt.coverImageUrl || "";
    var imgHtml = imgSrc
      ? '<img src="' +
        escHtml(imgSrc) +
        '" alt="' +
        escHtml(evt.title) +
        '" class="cms-blog-img" loading="lazy" />'
      : "";
    var dateText = evt.dateLabel || formatEventDate(evt.eventDate);
    var dateHtml = dateText
      ? '<span class="cms-events-date">' + escHtml(dateText) + "</span>"
      : "";
    var locationHtml = evt.location
      ? '<span class="cms-events-location">' + escHtml(evt.location) + "</span>"
      : "";
    var descHtml = evt.description
      ? '<p class="cms-blog-desc">' + escHtml(evt.description) + "</p>"
      : "";

    var galleryImages = (evt.gallery || [])
      .map(function (img) {
        return mediaUrl(img, "large");
      })
      .filter(Boolean);
    var cta = "View photos →";
    // An event whose link is just its poster image opens the poster in the
    // lightbox instead of navigating to a raw image file.
    if (!galleryImages.length && isImageUrl(evt.url)) {
      galleryImages = [mediaUrl(evt.coverImage, "large") || evt.url];
      cta = "View poster →";
    }

    var inner =
      imgHtml +
      dateHtml +
      '<span class="cms-blog-title">' +
      escHtml(evt.title) +
      "</span>" +
      descHtml +
      locationHtml;

    if (galleryImages.length > 0) {
      var key = evt.documentId || String(evt.id);
      _eventGalleries[key] = galleryImages;
      return (
        '<div class="cms-blog-card event-has-gallery" data-gallery-key="' +
        escHtml(key) +
        '">' +
        inner +
        '<span class="gallery-cta">' +
        cta +
        "</span>" +
        "</div>"
      );
    }

    return (
      '<a href="' +
      escHtml(evt.url || "#") +
      '" target="_blank" rel="noopener noreferrer" class="cms-blog-card">' +
      inner +
      "</a>"
    );
  }

  function loadEventsPage() {
    var el = document.getElementById("cms-events-page-list");
    if (!el) return;
    var pastEl = document.getElementById("cms-events-past-list");
    apiFetch(
      "/events?populate[0]=coverImage&populate[1]=gallery" +
        "&fields[0]=title&fields[1]=url&fields[2]=description" +
        "&fields[3]=eventDate&fields[4]=location&fields[5]=coverImageUrl&fields[6]=dateLabel" +
        "&sort=eventDate:asc&pagination[pageSize]=100",
    )
      .then(function (json) {
        var items = json.data || [];
        var now = Date.now();
        // Upcoming: a future date, or a month/year-only event (dateLabel, no fixed date)
        function isUpcoming(e) {
          if (e.eventDate) return new Date(e.eventDate).getTime() > now;
          return !!e.dateLabel;
        }
        var upcoming = items.filter(isUpcoming);
        var past = items.filter(function (e) {
          return !isUpcoming(e);
        });
        // Dated events first (soonest first); month/year-only events after them
        upcoming.sort(function (a, b) {
          var ta = a.eventDate ? new Date(a.eventDate).getTime() : Infinity;
          var tb = b.eventDate ? new Date(b.eventDate).getTime() : Infinity;
          return ta - tb;
        });
        past.sort(function (a, b) {
          return (
            new Date(b.eventDate || 0).getTime() -
            new Date(a.eventDate || 0).getTime()
          );
        });
        el.innerHTML = upcoming.length
          ? upcoming.map(renderEvent).join("")
          : '<p style="color:var(--muted)">No upcoming events at this time.</p>';
        if (pastEl) {
          pastEl.innerHTML = past.length
            ? past.map(renderEvent).join("")
            : '<p style="color:var(--muted)">No past events.</p>';
        }
      })
      .catch(function () {
        el.innerHTML =
          '<p style="color:var(--muted)">Could not load events.</p>';
      });
  }

  // ─── Homepage pop-ups: next event, or The Atlas ──────────────────────────
  // One pop-up per visit. With an upcoming event, the event shows; but if the
  // event showed last visit and The Atlas is due, The Atlas gets this visit.
  // The Atlas pop-up is due unless the visitor clicked through to it (never
  // again on this device), closed it in the last 14 days, or saw it already
  // this session.

  var LAST_POPUP_KEY = "caaf_last_popup";
  var ATLAS_KEY = "caaf_atlas_popup"; // "clicked" or the time it was closed
  var ATLAS_SNOOZE_MS = 14 * 24 * 60 * 60 * 1000;
  var ATLAS_DELAY_MS = 5000;

  function atlasPopupDue() {
    if (!document.getElementById("atlasDialog")) return false;
    try {
      if (sessionStorage.getItem(ATLAS_KEY)) return false;
    } catch (e) {}
    var state = readStore(ATLAS_KEY);
    if (state === "clicked") return false;
    var closedAt = parseInt(state, 10);
    return !closedAt || Date.now() - closedAt > ATLAS_SNOOZE_MS;
  }

  function loadHomePopups() {
    if (!document.querySelector(".hero")) return;
    var atlasDue = atlasPopupDue();
    fetchNextEvent()
      .catch(function () {
        return null;
      })
      .then(function (evt) {
        var eventLastTime = readStore(LAST_POPUP_KEY) === "event";
        if (evt && !(atlasDue && eventLastTime)) {
          writeStore(LAST_POPUP_KEY, "event");
          showEventModal(evt);
        } else if (atlasDue) {
          scheduleAtlasPopup();
        }
      });
  }

  // Waits ATLAS_DELAY_MS or until the visitor scrolls halfway past the hero,
  // whichever comes first, and never opens over the mobile menu or another
  // open dialog.
  function scheduleAtlasPopup() {
    var hero = document.querySelector(".hero");
    var fired = false;
    var timer = setTimeout(fire, ATLAS_DELAY_MS);
    function onScroll() {
      if (window.scrollY > hero.offsetHeight * 0.5) fire();
    }
    function fire() {
      if (fired) return;
      var menu = document.getElementById("mobileMenu");
      if (
        (menu && menu.classList.contains("open")) ||
        document.querySelector("dialog[open], #event-modal-overlay")
      ) {
        clearTimeout(timer);
        timer = setTimeout(fire, 2000);
        return;
      }
      fired = true;
      clearTimeout(timer);
      window.removeEventListener("scroll", onScroll);
      openAtlasPopup();
    }
    window.addEventListener("scroll", onScroll, { passive: true });
  }

  function openAtlasPopup() {
    var dialog = document.getElementById("atlasDialog");
    if (!dialog || typeof dialog.showModal !== "function") return;
    var wentToAtlas = false;
    writeStore(LAST_POPUP_KEY, "atlas");
    try {
      sessionStorage.setItem(ATLAS_KEY, "shown");
    } catch (e) {}

    if (!dialog._wired) {
      dialog._wired = true;
      dialog.addEventListener("click", function (e) {
        // A click on the dialog itself (not its content) is the backdrop.
        if (e.target === dialog || e.target.closest("[data-atlas-close]")) {
          dialog.close();
          return;
        }
        if (e.target.closest("[data-atlas-go]")) {
          wentToAtlas = true;
          writeStore(ATLAS_KEY, "clicked");
        }
      });
      dialog.addEventListener("close", function () {
        document.documentElement.classList.remove("atlas-pop-open");
        if (!wentToAtlas) writeStore(ATLAS_KEY, String(Date.now()));
      });
    }
    document.documentElement.classList.add("atlas-pop-open");
    dialog.showModal();
    // Start focus on the dialog, not its close button, so no focus ring
    // greets visitors who didn't use the keyboard; Tab reaches the button.
    dialog.focus();
  }

  function fetchNextEvent() {
    var now = new Date().toISOString();
    return apiFetch(
      "/events?filters[eventDate][$gt]=" +
        encodeURIComponent(now) +
        "&sort=eventDate:asc&pagination[pageSize]=1&populate=coverImage" +
        "&fields[0]=title&fields[1]=description&fields[2]=eventDate" +
        "&fields[3]=location&fields[4]=url&fields[5]=coverImageUrl&fields[6]=dateLabel",
    ).then(function (json) {
      return (json.data || [])[0] || null;
    });
  }

  function showEventModal(evt) {
    (function () {
        var imgSrc =
          (evt.coverImage && evt.coverImage.url) || evt.coverImageUrl || "";
        var meta = evt.dateLabel || formatEventDate(evt.eventDate);
        if (evt.location) meta += " · " + evt.location;

        var overlay = document.createElement("div");
        overlay.id = "event-modal-overlay";
        overlay.innerHTML =
          '<div id="event-modal">' +
          '<button id="event-modal-close" aria-label="Close">&times;</button>' +
          (imgSrc
            ? '<img src="' +
              escHtml(imgSrc) +
              '" alt="' +
              escHtml(evt.title) +
              '" />'
            : "") +
          '<div class="event-modal-body">' +
          '<p class="event-modal-label">Upcoming Event</p>' +
          '<h2 class="event-modal-title">' +
          escHtml(evt.title) +
          "</h2>" +
          (meta
            ? '<p class="event-modal-meta">' + escHtml(meta) + "</p>"
            : "") +
          '<a href="' +
          escHtml(evt.url) +
          '" target="_blank" rel="noopener noreferrer" class="btn-gold">' +
          'Register <span class="arrow" aria-hidden="true">&rarr;</span></a>' +
          "</div></div>";

        document.body.appendChild(overlay);
        document.body.style.overflow = "hidden";

        // Size modal width to match image aspect ratio so no black bars appear
        var modalImg = overlay.querySelector("img");
        if (modalImg) {
          function sizeModal() {
            var modal = document.getElementById("event-modal");
            var body = modal.querySelector(".event-modal-body");
            var bodyH = body ? body.offsetHeight : 0;
            var availH = window.innerHeight * 0.8 - bodyH;
            if (availH > 0 && modalImg.naturalHeight > 0) {
              var ratio = modalImg.naturalWidth / modalImg.naturalHeight;
              var ideal = Math.round(availH * ratio);
              var max = Math.round(window.innerWidth * 0.92);
              modal.style.width = Math.min(ideal, max) + "px";
            }
          }
          if (modalImg.complete && modalImg.naturalWidth) {
            sizeModal();
          } else {
            modalImg.addEventListener("load", sizeModal);
          }
        }

        function closeModal() {
          overlay.remove();
          document.body.style.overflow = "";
          document.removeEventListener("keydown", onEsc);
        }
        function onEsc(e) {
          if (e.key === "Escape") closeModal();
        }

        overlay.addEventListener("click", function (e) {
          if (e.target === overlay) closeModal();
        });
        overlay
          .querySelector("#event-modal-close")
          .addEventListener("click", closeModal);
        document.addEventListener("keydown", onEsc);
    })();
  }

  // ─── Init ─────────────────────────────────────────────────────────────────

  document.addEventListener("DOMContentLoaded", function () {
    loadTeamMembers();
    loadFeaturedDeals();
    loadBlogLinks();
    loadBlogPage();
    initResearchTabs();
    loadResources();
    loadEventsPage();
    loadHomePopups();
  });
})();
