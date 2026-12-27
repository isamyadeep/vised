(function () {
  'use strict';

  const $ = (sel, ctx = document) => ctx.querySelector(sel);
  const $$ = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const demoRoot = $('#demo');
  if (demoRoot) {
    const items = {
      h1: {
        el: $('[data-el="h1"]', demoRoot),
        label: 'Heading',
        tag: 'h1#hero-title',
        cls: 'hero-title',
        cur: 'Click the page. Edit the file.',
        base: 'Click the page. Edit the file.',
        size: 40,
        baseSize: 40,
        hasSize: true
      },
      p: {
        el: $('[data-el="p"]', demoRoot),
        label: 'Paragraph',
        tag: 'p.hero-lead',
        cls: 'hero-lead',
        cur: 'A local visual editor for HTML, Astro and React files.',
        base: 'A local visual editor for HTML, Astro and React files.',
        hasSize: false
      },
      a: {
        el: $('[data-el="a"]', demoRoot),
        label: 'Button',
        tag: 'a.btn-fill',
        cls: 'btn btn-fill',
        cur: 'Try the app',
        base: 'Try the app',
        hasSize: false
      }
    };

    const defaults = {};
    Object.keys(items).forEach((k) => {
      defaults[k] = { text: items[k].cur, size: items[k].size, baseSize: items[k].baseSize };
    });

    const status = $('#demoStatus');
    const diffEl = $('#vDiff');
    const pendingBar = $('#pendingBar');
    const pendingText = $('#pendingText');
    const applyBtn = $('#applyBtn');
    const cancelBtn = $('#cancelBtn');
    const applyBtnSide = $('#applyBtnSide');
    const cancelBtnSide = $('#cancelBtnSide');
    const inspTag = $('#inspTag');
    const inspClass = $('#inspClass');
    const inspText = $('#inspText');
    const inspTextLabel = $('#inspTextLabel');
    const fieldSize = $('#fieldSize');
    const sizeBtns = $$('[data-size]', demoRoot);
    const treeNodes = $$('[data-node]', demoRoot);
    const srcH1Class = $('#srcH1Class');
    const srcH1Text = $('#srcH1Text');
    const srcPText = $('#srcPText');
    const srcAText = $('#srcAText');
    const codeLines = $$('#vCode li', demoRoot);

    let current = 'h1';

    const norm = (s) => s.replace(/\s+/g, ' ').trim();
    const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

    function changes() {
      const out = [];
      Object.keys(items).forEach((k) => {
        const it = items[k];
        if (it.cur !== it.base) out.push({ key: k, kind: 'text', label: it.label, oldV: it.base, newV: it.cur });
        if (it.hasSize && it.size !== it.baseSize) {
          out.push({
            key: k,
            kind: 'class',
            label: 'Heading size',
            oldV: 'text-[' + it.baseSize + 'px]',
            newV: 'text-[' + it.size + 'px]'
          });
        }
      });
      return out;
    }

    function render() {
      Object.keys(items).forEach((k) => {
        const it = items[k];
        if (!it.el) return;
        if (document.activeElement !== it.el) it.el.textContent = it.cur;
        it.el.classList.toggle('is-sel', k === current);
        if (it.hasSize) it.el.style.fontSize = it.size + 'px';
      });

      treeNodes.forEach((b) => {
        const on = b.dataset.node === current;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });

      const sel = items[current];
      if (inspTag) inspTag.textContent = sel.tag;
      if (inspClass) inspClass.textContent = sel.cls + (sel.hasSize ? ' text-[' + sel.size + 'px]' : '');
      if (inspTextLabel) inspTextLabel.textContent = sel.label;
      if (inspText && document.activeElement !== inspText) inspText.value = sel.cur;
      if (fieldSize) fieldSize.hidden = !sel.hasSize;

      sizeBtns.forEach((b) => {
        const on = sel.hasSize && parseInt(b.dataset.size, 10) === items.h1.size;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });

      if (srcH1Class) srcH1Class.textContent = '"hero-title text-[' + items.h1.size + 'px]"';
      if (srcH1Text) srcH1Text.textContent = items.h1.cur;
      if (srcPText) srcPText.textContent = items.p.cur;
      if (srcAText) srcAText.textContent = items.a.cur;

      codeLines.forEach((li) => {
        const keys = (li.dataset.el || '').split(' ');
        li.classList.toggle('is-hit', keys.indexOf(current) !== -1);
      });

      const ch = changes();
      if (diffEl) {
        if (!ch.length) {
          diffEl.innerHTML = '<span class="empty">No changes.</span>';
        } else {
          diffEl.innerHTML = ch.map((c) => (
            '<span class="del">- ' + esc(c.oldV) + '</span><span class="add">+ ' + esc(c.newV) + '</span>'
          )).join('');
        }
      }

      if (pendingBar) {
        pendingBar.hidden = ch.length === 0;
        if (ch.length && pendingText) {
          pendingText.innerHTML = '<b>' + esc(ch[0].label) + '</b> changed. Not saved yet.';
        }
      }

      [applyBtn, applyBtnSide].forEach((b) => { if (b) b.disabled = ch.length === 0; });
      [cancelBtn, cancelBtnSide].forEach((b) => { if (b) b.disabled = ch.length === 0; });

      if (status) {
        status.classList.toggle('is-busy', ch.length > 0);
        if (ch.length) {
          status.innerHTML = '<i></i> ' + ch.length + ' pending';
        } else {
          status.innerHTML = '<i></i> Ready';
        }
      }
    }

    Object.keys(items).forEach((k) => {
      const it = items[k];
      const el = it.el;
      if (!el) return;
      el.addEventListener('click', (e) => {
        if (k === 'a') e.preventDefault();
        current = k;
        render();
      });
      el.addEventListener('focus', () => {
        if (k === 'h1' || k === 'p') {
          current = k;
          render();
        }
      });
      if (el.isContentEditable) {
        el.addEventListener('input', () => {
          it.cur = norm(el.textContent);
          render();
        });
        el.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            el.blur();
          }
        });
        el.addEventListener('blur', () => {
          it.cur = norm(el.textContent) || it.base;
          render();
        });
      }
    });

    if (inspText) {
      inspText.addEventListener('input', () => {
        items[current].cur = inspText.value;
        render();
      });
    }

    treeNodes.forEach((b) => {
      b.addEventListener('click', () => {
        current = b.dataset.node;
        render();
      });
    });

    sizeBtns.forEach((b) => {
      b.addEventListener('click', () => {
        current = 'h1';
        items.h1.size = parseInt(b.dataset.size, 10);
        render();
      });
    });

    function applyChanges() {
      const ch = changes();
      if (!ch.length) return;
      Object.keys(items).forEach((k) => {
        const it = items[k];
        it.base = it.cur;
        if (it.hasSize) it.baseSize = it.size;
      });
      render();
    }

    function cancelChanges() {
      if (!changes().length) return;
      Object.keys(items).forEach((k) => {
        const it = items[k];
        it.cur = it.base;
        if (it.hasSize) it.size = it.baseSize;
      });
      render();
    }

    if (applyBtn) applyBtn.addEventListener('click', applyChanges);
    if (applyBtnSide) applyBtnSide.addEventListener('click', applyChanges);
    if (cancelBtn) cancelBtn.addEventListener('click', cancelChanges);
    if (cancelBtnSide) cancelBtnSide.addEventListener('click', cancelChanges);

    const resetBtn = $('#resetBtn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        Object.keys(items).forEach((k) => {
          const it = items[k];
          it.cur = defaults[k].text;
          it.base = defaults[k].text;
          if (it.hasSize) {
            it.size = defaults[k].size;
            it.baseSize = defaults[k].baseSize;
          }
          if (it.el) it.el.textContent = it.cur;
        });
        current = 'h1';
        render();
      });
    }

    render();
  }

  const copyBtn = $('#copyBtn');
  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      const snippet = [
        'index.astro / pending diff',
        '- <h1 class="hero-title text-[40px]">',
        '+ <h1 class="hero-title text-[53px]">',
        '  Click the page. Edit the file.',
        '  </h1>'
      ].join('\n');
      let ok = false;
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(snippet);
          ok = true;
        } else {
          const ta = document.createElement('textarea');
          ta.value = snippet;
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          ok = document.execCommand('copy');
          ta.remove();
        }
      } catch (err) {
        ok = false;
      }
      copyBtn.textContent = ok ? 'Copied' : 'Copy failed';
      window.setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1800);
    });
  }

  const nav = $('#nav');
  const onScroll = () => { if (nav) nav.classList.toggle('is-scrolled', window.scrollY > 10); };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  const menuBtn = $('#menuBtn');
  const mobileMenu = $('#mobileMenu');
  function closeMenu() {
    if (!menuBtn || !mobileMenu) return;
    menuBtn.setAttribute('aria-expanded', 'false');
    mobileMenu.hidden = true;
    document.body.style.overflow = '';
  }
  if (menuBtn && mobileMenu) {
    menuBtn.addEventListener('click', () => {
      const open = menuBtn.getAttribute('aria-expanded') === 'true';
      menuBtn.setAttribute('aria-expanded', String(!open));
      mobileMenu.hidden = open;
      document.body.style.overflow = open ? '' : 'hidden';
    });
    $$('a', mobileMenu).forEach((a) => a.addEventListener('click', closeMenu));
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !mobileMenu.hidden) {
        closeMenu();
        menuBtn.focus();
      }
    });
  }

  const sections = ['product', 'workflow', 'dev-server', 'limits', 'faq'];
  const navLinks = $$('.nav__links a');
  if ('IntersectionObserver' in window && navLinks.length) {
    const spy = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          navLinks.forEach((a) => a.classList.toggle('is-active', a.getAttribute('href') === '#' + entry.target.id));
        }
      });
    }, { rootMargin: '-40% 0px -50% 0px' });
    sections.forEach((id) => {
      const el = document.getElementById(id);
      if (el) spy.observe(el);
    });
  }

  const faqRoot = $('.faq__list');
  if (faqRoot && !reduce && typeof Element.prototype.animate === 'function') {
    const faqItems = $$('details', faqRoot).map((item) => {
      const answer = $('p', item);
      const summary = $('summary', item);
      if (!answer || !summary) return null;
      const wrap = document.createElement('div');
      wrap.className = 'faq__answer';
      answer.parentNode.insertBefore(wrap, answer);
      wrap.appendChild(answer);
      return { item, summary, answer: wrap, anim: null, token: 0, targetOpen: item.open, resolveClose: null };
    }).filter(Boolean);
    let faqSeq = 0;

    const openFaq = (entry) => {
      entry.token++;
      const token = entry.token;
      if (entry.resolveClose) { entry.resolveClose(); entry.resolveClose = null; }
      if (entry.anim) { entry.anim.cancel(); entry.anim = null; }
      entry.item.open = true;
      entry.item.classList.remove('is-closing');
      entry.targetOpen = true;
      const a = entry.answer;
      a.style.height = '';
      a.style.opacity = '';
      const target = a.scrollHeight;
      if (target <= 0) return;
      a.style.height = '0px';
      a.style.opacity = '0';
      const anim = a.animate(
        [{ height: '0px', opacity: 0 }, { height: target + 'px', opacity: 1 }],
        { duration: 340, easing: 'cubic-bezier(.22,.7,.2,1)' }
      );
      entry.anim = anim;
      anim.onfinish = () => {
        if (entry.token !== token) return;
        a.style.height = '';
        a.style.opacity = '';
        entry.anim = null;
      };
    };

    const closeFaq = (entry) => new Promise((resolve) => {
      if (entry.resolveClose) { entry.resolveClose(); entry.resolveClose = null; }
      entry.token++;
      const token = entry.token;
      if (entry.anim) { entry.anim.cancel(); entry.anim = null; }
      entry.targetOpen = false;
      const a = entry.answer;
      if (!entry.item.open) {
        entry.item.classList.remove('is-closing');
        a.style.height = '';
        a.style.opacity = '';
        resolve();
        return;
      }
      const start = a.getBoundingClientRect().height || a.scrollHeight;
      entry.item.classList.add('is-closing');
      a.style.height = start + 'px';
      a.style.opacity = '1';
      const anim = a.animate(
        [{ height: start + 'px', opacity: 1 }, { height: '0px', opacity: 0 }],
        { duration: 280, easing: 'cubic-bezier(.4,0,.2,1)' }
      );
      entry.anim = anim;
      const done = () => {
        if (entry.resolveClose === done) entry.resolveClose = null;
        resolve();
      };
      entry.resolveClose = done;
      anim.onfinish = () => {
        if (entry.token !== token) return;
        entry.item.open = false;
        entry.item.classList.remove('is-closing');
        a.style.height = '';
        a.style.opacity = '';
        entry.anim = null;
        done();
      };
    });

    faqItems.forEach((entry) => {
      entry.summary.addEventListener('click', (e) => {
        e.preventDefault();
        const seq = ++faqSeq;
        if (entry.targetOpen) {
          closeFaq(entry);
          return;
        }
        const others = faqItems.filter((other) => other !== entry && (other.targetOpen || other.item.open));
        Promise.all(others.map(closeFaq)).then(() => {
          if (seq !== faqSeq) return;
          openFaq(entry);
        });
      });
    });
  }

  const faqMeasureRoot = $('.faq__list');
  if (faqMeasureRoot) {
    const faqMeasureItems = $$('details', faqMeasureRoot);
    const measureFaq = () => {
      if (!faqMeasureItems.length) return;
      const openStates = faqMeasureItems.map((d) => d.open);
      faqMeasureRoot.style.minHeight = '0px';
      let max = 0;
      faqMeasureItems.forEach((item, i) => {
        faqMeasureItems.forEach((other, j) => { other.open = j === i; });
        max = Math.max(max, faqMeasureRoot.offsetHeight);
      });
      faqMeasureItems.forEach((item, i) => { item.open = openStates[i]; });
      void faqMeasureRoot.offsetHeight;
      faqMeasureRoot.style.minHeight = max + 'px';
    };
    measureFaq();
    let faqMeasureRaf = 0;
    window.addEventListener('resize', () => {
      cancelAnimationFrame(faqMeasureRaf);
      faqMeasureRaf = requestAnimationFrame(measureFaq);
    });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(measureFaq);
  }

  const workflowRoot = $('.workflow__panel');
  if (workflowRoot) {
    const tabs = $$('.workflow__tab', workflowRoot);
    const steps = $$('.workflow__step', workflowRoot);
    const scenes = $$('.workflow__scene', workflowRoot);
    const ids = tabs.map((tab) => tab.dataset.tab);
    const WORKFLOW_MS = 10000;
    let activeId = ids[0];
    let progress = 0;
    let rafId = 0;
    let last = 0;
    let inView = true;

    const setWorkflowProgress = () => {
      const active = steps.find((step) => step.dataset.step === activeId);
      const bar = active ? $('.workflow__bar i', active) : null;
      if (bar) bar.style.width = (progress * 100).toFixed(1) + '%';
    };
    const stopWorkflowLoop = () => { if (rafId) { cancelAnimationFrame(rafId); rafId = 0; } };
    const tickWorkflow = (now) => {
      rafId = 0;
      if (!last) last = now;
      progress = Math.min(1, progress + (now - last) / WORKFLOW_MS);
      last = now;
      if (progress >= 1) {
        setWorkflowStep(ids[(ids.indexOf(activeId) + 1) % ids.length]);
        return;
      }
      setWorkflowProgress();
      rafId = requestAnimationFrame(tickWorkflow);
    };
    const startWorkflowLoop = () => {
      if (reduce || rafId || !inView) return;
      last = 0;
      rafId = requestAnimationFrame(tickWorkflow);
    };
    function setWorkflowStep(id) {
      activeId = id;
      progress = 0;
      stopWorkflowLoop();
      tabs.forEach((tab) => {
        const on = tab.dataset.tab === id;
        tab.classList.toggle('is-active', on);
        tab.setAttribute('aria-selected', String(on));
        tab.tabIndex = on ? 0 : -1;
      });
      steps.forEach((step) => {
        const on = step.dataset.step === id;
        step.hidden = !on;
        step.classList.toggle('is-active', on);
        const bar = $('.workflow__bar i', step);
        if (bar && !on) bar.style.width = '0%';
      });
      scenes.forEach((scene) => { const on = scene.dataset.scene === id; scene.hidden = !on; scene.classList.toggle('is-active', on); });
      setWorkflowProgress();
      startWorkflowLoop();
    }
    tabs.forEach((tab, i) => {
      tab.addEventListener('click', () => setWorkflowStep(tab.dataset.tab));
      tab.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        e.preventDefault();
        const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
        next.focus();
        setWorkflowStep(next.dataset.tab);
      });
    });
    if ('IntersectionObserver' in window && !reduce) {
      const io = new IntersectionObserver((entries) => {
        inView = entries[0].isIntersecting;
        if (inView) startWorkflowLoop(); else stopWorkflowLoop();
      }, { threshold: 0.2 });
      io.observe(workflowRoot);
    }
    setWorkflowStep(ids[0]);
  }

  const devRoot = $('.devsetup');
  if (devRoot) {
    const devItems = $$('.devsetup__item', devRoot);
    const devScenes = $$('.devsetup__scene', devRoot);
    const devStepsList = $('.devsetup__steps', devRoot);
    const devPanel = $('.devsetup__panel', devRoot);
    const devIds = devItems.map((item) => item.dataset.step);
    const DEV_MS = 12000;
    let devActiveId = devIds[0];
    let devProgress = 0;
    let devRafId = 0;
    let devLast = 0;
    let devInView = true;

    const setDevProgress = () => {
      const active = devItems.find((item) => item.dataset.step === devActiveId);
      const bar = active ? $('.devsetup__bar i', active) : null;
      if (bar) bar.style.width = (devProgress * 100).toFixed(1) + '%';
    };
    const stopDevLoop = () => { if (devRafId) { cancelAnimationFrame(devRafId); devRafId = 0; } };
    const tickDev = (now) => {
      devRafId = 0;
      if (!devLast) devLast = now;
      devProgress = Math.min(1, devProgress + (now - devLast) / DEV_MS);
      devLast = now;
      if (devProgress >= 1) {
        setDevStep(devIds[(devIds.indexOf(devActiveId) + 1) % devIds.length]);
        return;
      }
      setDevProgress();
      devRafId = requestAnimationFrame(tickDev);
    };
    const startDevLoop = () => {
      if (reduce || devRafId || !devInView) return;
      devLast = 0;
      devRafId = requestAnimationFrame(tickDev);
    };
    function setDevStep(id) {
      devActiveId = id;
      devProgress = 0;
      stopDevLoop();
      devItems.forEach((item) => {
        const on = item.dataset.step === id;
        item.classList.toggle('is-active', on);
        const btn = $('.devsetup__step', item);
        if (btn) btn.setAttribute('aria-expanded', String(on));
        const bar = $('.devsetup__bar i', item);
        if (bar && !on) bar.style.width = '0%';
      });
      devScenes.forEach((scene) => { const on = scene.dataset.scene === id; scene.hidden = !on; scene.classList.toggle('is-active', on); });
      setDevProgress();
      startDevLoop();
    }
    const measureDevSteps = () => {
      if (!devStepsList || !devPanel) return;
      devPanel.classList.add('is-measuring');
      devStepsList.style.minHeight = '0px';
      let max = 0;
      devIds.forEach((id) => {
        devItems.forEach((item) => item.classList.toggle('is-active', item.dataset.step === id));
        max = Math.max(max, devStepsList.offsetHeight);
      });
      devItems.forEach((item) => item.classList.toggle('is-active', item.dataset.step === devActiveId));
      devStepsList.style.minHeight = max + 'px';
      void devStepsList.offsetHeight;
      devPanel.classList.remove('is-measuring');
    };
    devItems.forEach((item) => {
      const btn = $('.devsetup__step', item);
      if (btn) btn.addEventListener('click', () => setDevStep(item.dataset.step));
    });
    if ('IntersectionObserver' in window && !reduce) {
      const io = new IntersectionObserver((entries) => {
        devInView = entries[0].isIntersecting;
        if (devInView) startDevLoop(); else stopDevLoop();
      }, { threshold: 0.2 });
      io.observe(devRoot);
    }
    setDevStep(devIds[0]);
    measureDevSteps();
    let devMeasureRaf = 0;
    window.addEventListener('resize', () => {
      cancelAnimationFrame(devMeasureRaf);
      devMeasureRaf = requestAnimationFrame(measureDevSteps);
    });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(measureDevSteps);
  }

  const revealEls = $$('.reveal');
  if ('IntersectionObserver' in window && !reduce) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.06, rootMargin: '0px 0px -30px 0px' });
    revealEls.forEach((el) => io.observe(el));
  } else {
    revealEls.forEach((el) => el.classList.add('is-visible'));
  }
})();
