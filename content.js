(function() {
  'use strict';

  let settings = {
    enabled: true,
    density: 10,
    languages: ['en'],
    levels: ['高考'],
    blacklist: [],
    showPhonetic: true,
    showExample: true
  };

  let wordMap = new Map();
  let processedNodes = new WeakSet();
  let hoverCard = null;
  let currentWord = null;

  function isBlacklisted() {
    if (!settings.blacklist || settings.blacklist.length === 0) return false;
    const hostname = location.hostname;
    return settings.blacklist.some(site => {
      return hostname === site || hostname.endsWith('.' + site);
    });
  }

  async function loadSettings() {
    try {
      const result = await chrome.storage.local.get('settings');
      if (result.settings) {
        settings = { ...settings, ...result.settings };
      }
    } catch (e) {
      console.log('使用默认设置');
    }
    buildWordMap();
  }

  function buildWordMap() {
    wordMap.clear();
    if (typeof WORD_DATABASE === 'undefined') return;

    settings.languages.forEach(lang => {
      if (WORD_DATABASE[lang]) {
        settings.levels.forEach(level => {
          if (WORD_DATABASE[lang][level]) {
            WORD_DATABASE[lang][level].forEach(word => {
              const key = word.zh;
              const displayWord = lang === 'ja' ? word.ja : word.en;
              const entry = { 
                zh: word.zh, 
                display: displayWord, 
                phonetic: word.phonetic || word.romaji || '', 
                def: word.def || '', 
                pos: word.pos || '', 
                example: word.example || '', 
                exampleZh: word.exampleZh || '', 
                lang, 
                level 
              };
              if (wordMap.has(key)) {
                wordMap.get(key).push(entry);
              } else {
                wordMap.set(key, [entry]);
              }
            });
          }
        });
      }
    });
  }

  function pickRandomEntry(entries) {
    return entries[Math.floor(Math.random() * entries.length)];
  }

  function shouldReplace() {
    return settings.enabled && wordMap.size > 0 && !isBlacklisted();
  }

  function getRandomWord() {
    const allEntries = [];
    wordMap.forEach(entries => allEntries.push(...entries));
    if (allEntries.length === 0) return null;
    return allEntries[Math.floor(Math.random() * allEntries.length)];
  }

  function shouldReplaceThisWord() {
    return Math.random() < (settings.density / 100);
  }

  function processTextNode(textNode) {
    if (!shouldReplace()) return;
    if (processedNodes.has(textNode)) return;
    if (!textNode.nodeValue.trim()) return;

    const text = textNode.nodeValue;
    const matches = [];

    wordMap.forEach((entries, chinese) => {
      if (text.includes(chinese) && shouldReplaceThisWord()) {
        const index = text.indexOf(chinese);
        if (index !== -1) {
          const wordData = pickRandomEntry(entries);
          matches.push({ chinese, wordData, index, length: chinese.length });
        }
      }
    });

    if (matches.length === 0) return;

    matches.sort((a, b) => {
      if (a.index !== b.index) return a.index - b.index;
      return b.length - a.length;
    });

    const replacements = [];
    let lastEnd = 0;
    matches.forEach(m => {
      if (m.index >= lastEnd) {
        replacements.push(m);
        lastEnd = m.index + m.length;
      }
    });

    const fragment = document.createDocumentFragment();
    let lastIndex = 0;
    const newNodes = [];

    replacements.forEach(({ chinese, wordData, index }) => {
      if (index > lastIndex) {
        const tn = document.createTextNode(text.slice(lastIndex, index));
        newNodes.push(tn);
        fragment.appendChild(tn);
      }

      const span = document.createElement('span');
      span.className = 'bilingual-replaced';
      span.dataset.original = chinese;
      span.dataset.word = wordData.display;
      span.dataset.phonetic = wordData.phonetic;
      span.dataset.def = wordData.def;
      span.dataset.pos = wordData.pos;
      span.dataset.example = wordData.example;
      span.dataset.exampleZh = wordData.exampleZh;
      span.dataset.level = wordData.level;
      span.dataset.lang = wordData.lang;

      span.textContent = wordData.display;

      fragment.appendChild(span);
      lastIndex = index + chinese.length;
    });

    if (lastIndex < text.length) {
      const tn = document.createTextNode(text.slice(lastIndex));
      newNodes.push(tn);
      fragment.appendChild(tn);
    }

    if (replacements.length > 0) {
      newNodes.forEach(n => processedNodes.add(n));
      textNode.parentNode.replaceChild(fragment, textNode);
      processedNodes.add(textNode);
    }
  }

  const BATCH_SIZE = 50;

  const SKIP_TAGS = ['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'CODE', 'PRE', 'IFRAME'];

  function processElement(element) {
    if (SKIP_TAGS.includes(element.tagName)) return;
    if (element.classList && element.classList.contains('bilingual-replaced')) return;
    if (element.classList && element.classList.contains('bilingual-hover-card')) return;
    if (!shouldReplace()) return;

    const walker = document.createTreeWalker(
      element,
      NodeFilter.SHOW_TEXT,
      {
        acceptNode(node) {
          const parent = node.parentElement;
          if (!parent) return NodeFilter.FILTER_REJECT;
          if (parent.closest('script,style,textarea,input,code,pre,iframe')) return NodeFilter.FILTER_REJECT;
          if (parent.closest('.bilingual-replaced, .bilingual-hover-card')) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
      },
      false
    );

    const textNodes = [];
    let node;
    while (node = walker.nextNode()) {
      textNodes.push(node);
    }

    processBatch(textNodes, 0);
  }

  function processBatch(nodes, startIndex) {
    const endIndex = Math.min(startIndex + BATCH_SIZE, nodes.length);
    
    for (let i = startIndex; i < endIndex; i++) {
      processTextNode(nodes[i]);
    }

    if (endIndex < nodes.length) {
      const next = endIndex;
      scheduleIdle(() => processBatch(nodes, next));
    }
  }

  function scheduleIdle(fn) {
    if (typeof requestIdleCallback !== 'undefined') {
      requestIdleCallback(fn, { timeout: 200 });
    } else {
      setTimeout(fn, 16);
    }
  }

  function createHoverCard() {
    if (hoverCard) return hoverCard;

    hoverCard = document.createElement('div');
    hoverCard.className = 'bilingual-hover-card';
    hoverCard.innerHTML = `
      <div class="bilingual-card-header">
        <span class="bilingual-word"></span>
        <span class="bilingual-level"></span>
      </div>
      <div class="bilingual-phonetic"></div>
      <div class="bilingual-definition"></div>
      <div class="bilingual-example">
        <div class="bilingual-example-en"></div>
        <div class="bilingual-example-zh"></div>
      </div>
      <div class="bilingual-card-actions">
        <button class="bilingual-btn-know">✓ 认识了</button>
        <button class="bilingual-btn-unknown">✗ 还不会</button>
      </div>
    `;

    document.body.appendChild(hoverCard);

    hoverCard.querySelector('.bilingual-btn-know').addEventListener('click', () => {
      markWordAsKnown(currentWord);
      hideHoverCard();
    });

    hoverCard.querySelector('.bilingual-btn-unknown').addEventListener('click', () => {
      markWordAsUnknown(currentWord);
      hideHoverCard();
    });

    attachCardListeners();

    return hoverCard;
  }

  function showHoverCard(element, event) {
    const card = createHoverCard();
    currentWord = {
      word: element.dataset.word,
      original: element.dataset.original,
      phonetic: element.dataset.phonetic,
      def: element.dataset.def,
      pos: element.dataset.pos,
      example: element.dataset.example,
      exampleZh: element.dataset.exampleZh,
      level: element.dataset.level,
      lang: element.dataset.lang
    };

    card.querySelector('.bilingual-word').textContent = element.dataset.word;
    card.querySelector('.bilingual-level').textContent = element.dataset.level;
    
    const phoneticEl = card.querySelector('.bilingual-phonetic');
    if (settings.showPhonetic && element.dataset.phonetic) {
      phoneticEl.textContent = element.dataset.phonetic;
      phoneticEl.style.display = 'block';
    } else {
      phoneticEl.style.display = 'none';
    }
    
    card.querySelector('.bilingual-definition').textContent = 
      `${element.dataset.pos} ${element.dataset.def}`.trim();
    
    const exampleEl = card.querySelector('.bilingual-example');
    if (settings.showExample && element.dataset.example) {
      card.querySelector('.bilingual-example-en').textContent = element.dataset.example;
      card.querySelector('.bilingual-example-zh').textContent = element.dataset.exampleZh;
      exampleEl.style.display = 'block';
    } else {
      exampleEl.style.display = 'none';
    }

    const rect = element.getBoundingClientRect();
    card.style.display = 'block';
    card.style.left = `${rect.left + window.scrollX}px`;
    card.style.top = `${rect.bottom + window.scrollY + 8}px`;

    const cardRect = card.getBoundingClientRect();
    if (cardRect.right > window.innerWidth) {
      card.style.left = `${window.innerWidth - cardRect.width - 16}px`;
    }
    if (cardRect.bottom > window.innerHeight) {
      card.style.top = `${rect.top + window.scrollY - cardRect.height - 8}px`;
    }
  }

  function hideHoverCard() {
    if (hoverCard) {
      hoverCard.style.display = 'none';
    }
    currentWord = null;
  }

  async function markWordAsKnown(wordData) {
    if (!wordData) return;
    
    try {
      const result = await chrome.storage.local.get('learningProgress');
      const progress = result.learningProgress || {};
      const key = `${wordData.lang}_${wordData.word}`;
      
      progress[key] = {
        word: wordData.word,
        original: wordData.original,
        lang: wordData.lang,
        level: wordData.level,
        known: true,
        lastReview: Date.now(),
        nextReview: Date.now() + 24 * 60 * 60 * 1000,
        reviewCount: (progress[key]?.reviewCount || 0) + 1
      };
      
      await chrome.storage.local.set({ learningProgress: progress });
    } catch (e) {
      console.error('保存学习记录失败:', e);
    }
  }

  async function markWordAsUnknown(wordData) {
    if (!wordData) return;
    
    try {
      const result = await chrome.storage.local.get('learningProgress');
      const progress = result.learningProgress || {};
      const key = `${wordData.lang}_${wordData.word}`;
      
      progress[key] = {
        word: wordData.word,
        original: wordData.original,
        lang: wordData.lang,
        level: wordData.level,
        known: false,
        lastReview: Date.now(),
        nextReview: Date.now() + 10 * 60 * 1000,
        reviewCount: (progress[key]?.reviewCount || 0) + 1
      };
      
      await chrome.storage.local.set({ learningProgress: progress });
    } catch (e) {
      console.error('保存学习记录失败:', e);
    }
  }

  let hoverTimeout = null;

  function initEventListeners() {
    document.addEventListener('mouseover', (e) => {
      const target = e.target.closest('.bilingual-replaced');
      if (target) {
        if (hoverTimeout) {
          clearTimeout(hoverTimeout);
          hoverTimeout = null;
        }
        showHoverCard(target, e);
      }
    });

    document.addEventListener('mouseout', (e) => {
      const target = e.target.closest('.bilingual-replaced');
      if (target) {
        hoverTimeout = setTimeout(() => {
          if (hoverCard && !hoverCard.matches(':hover')) {
            hideHoverCard();
          }
          hoverTimeout = null;
        }, 300);
      }
    });
  }

  function attachCardListeners() {
    if (!hoverCard || hoverCard._listenersAttached) return;
    hoverCard._listenersAttached = true;

    hoverCard.addEventListener('mouseenter', () => {
      if (hoverTimeout) {
        clearTimeout(hoverTimeout);
        hoverTimeout = null;
      }
    });

    hoverCard.addEventListener('mouseleave', () => {
      hoverTimeout = setTimeout(() => {
        hideHoverCard();
        hoverTimeout = null;
      }, 300);
    });
  }

  let mutationQueue = [];
  let mutationTimer = null;

  function observeDOMChanges() {
    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        if (mutation.type === 'childList') {
          mutation.addedNodes.forEach((node) => {
            if (node.nodeType === Node.ELEMENT_NODE) {
              if (node.classList && (node.classList.contains('bilingual-replaced') || node.classList.contains('bilingual-hover-card'))) return;
              if (node.closest && node.closest('.bilingual-replaced, .bilingual-hover-card')) return;
              mutationQueue.push({ type: 'element', node });
            } else if (node.nodeType === Node.TEXT_NODE) {
              if (node.parentElement && node.parentElement.closest('.bilingual-replaced, .bilingual-hover-card')) return;
              mutationQueue.push({ type: 'text', node });
            }
          });
        }
      });

      if (mutationTimer) clearTimeout(mutationTimer);
      mutationTimer = setTimeout(flushMutationQueue, 150);
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
  }

  function flushMutationQueue() {
    const queue = mutationQueue;
    mutationQueue = [];
    mutationTimer = null;

    queue.forEach(({ type, node }) => {
      if (!node.isConnected) return;
      if (type === 'element') {
        processElement(node);
      } else {
        processTextNode(node);
      }
    });
  }

  function restoreAllOriginals() {
    document.querySelectorAll('.bilingual-replaced').forEach(el => {
      const original = el.dataset.original;
      const textNode = document.createTextNode(original);
      el.parentNode.replaceChild(textNode, el);
    });
  }

  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'toggle') {
      settings.enabled = request.enabled;
      if (!settings.enabled) {
        restoreAllOriginals();
      } else {
        processElement(document.body);
      }
      sendResponse({ success: true });
    } else if (request.action === 'updateSettings') {
      settings = { ...settings, ...request.settings };
      buildWordMap();
      restoreAllOriginals();
      if (settings.enabled) {
        processElement(document.body);
      }
      sendResponse({ success: true });
    } else if (request.action === 'getStatus') {
      sendResponse({
        enabled: settings.enabled,
        wordCount: wordMap.size,
        replacedCount: document.querySelectorAll('.bilingual-replaced').length
      });
    }
    return true;
  });

  async function init() {
    await loadSettings();
    initEventListeners();
    observeDOMChanges();
    if (settings.enabled) {
      processElement(document.body);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
