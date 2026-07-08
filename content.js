(function() {
  'use strict';

  let settings = {
    enabled: true,
    density: 0.1,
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
              wordMap.set(key, { 
                zh: word.zh, 
                display: displayWord, 
                phonetic: word.phonetic || word.romaji || '', 
                def: word.def || '', 
                pos: word.pos || '', 
                example: word.example || '', 
                exampleZh: word.exampleZh || '', 
                lang, 
                level 
              });
            });
          }
        });
      }
    });
  }

  function shouldReplace() {
    return settings.enabled && wordMap.size > 0;
  }

  function getRandomWord() {
    const words = Array.from(wordMap.values());
    if (words.length === 0) return null;
    return words[Math.floor(Math.random() * words.length)];
  }

  function shouldReplaceThisWord() {
    return Math.random() < (settings.density / 100);
  }

  function processTextNode(textNode) {
    if (!shouldReplace()) return;
    if (processedNodes.has(textNode)) return;
    if (!textNode.nodeValue.trim()) return;

    const text = textNode.nodeValue;
    let hasReplaced = false;
    let newText = text;
    const replacements = [];

    wordMap.forEach((wordData, chinese) => {
      if (text.includes(chinese) && shouldReplaceThisWord()) {
        replacements.push({ chinese, wordData });
      }
    });

    if (replacements.length === 0) return;

    replacements.sort((a, b) => b.chinese.length - a.chinese.length);

    const fragment = document.createDocumentFragment();
    let lastIndex = 0;

    replacements.forEach(({ chinese, wordData }) => {
      const index = text.indexOf(chinese, lastIndex);
      if (index === -1) return;

      if (index > lastIndex) {
        fragment.appendChild(document.createTextNode(text.slice(lastIndex, index)));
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
      hasReplaced = true;
    });

    if (lastIndex < text.length) {
      fragment.appendChild(document.createTextNode(text.slice(lastIndex)));
    }

    if (hasReplaced) {
      textNode.parentNode.replaceChild(fragment, textNode);
      processedNodes.add(textNode);
    }
  }

  function processElement(element) {
    const skipTags = ['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'CODE', 'PRE', 'IFRAME'];
    if (skipTags.includes(element.tagName)) return;
    if (element.classList && element.classList.contains('bilingual-replaced')) return;
    if (element.classList && element.classList.contains('bilingual-hover-card')) return;

    const walker = document.createTreeWalker(
      element,
      NodeFilter.SHOW_TEXT,
      null,
      false
    );

    const textNodes = [];
    let node;
    while (node = walker.nextNode()) {
      textNodes.push(node);
    }

    textNodes.forEach(processTextNode);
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
    card.querySelector('.bilingual-phonetic').textContent = element.dataset.phonetic;
    card.querySelector('.bilingual-definition').textContent = 
      `${element.dataset.pos} ${element.dataset.def}`;
    card.querySelector('.bilingual-example-en').textContent = element.dataset.example;
    card.querySelector('.bilingual-example-zh').textContent = element.dataset.exampleZh;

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

  function initEventListeners() {
    document.addEventListener('mouseover', (e) => {
      const target = e.target.closest('.bilingual-replaced');
      if (target) {
        showHoverCard(target, e);
      }
    });

    document.addEventListener('mouseout', (e) => {
      const target = e.target.closest('.bilingual-replaced');
      const card = e.target.closest('.bilingual-hover-card');
      if (target || card) {
        setTimeout(() => {
          if (!hoverCard?.matches(':hover') && 
              !document.querySelector('.bilingual-replaced:hover')) {
            hideHoverCard();
          }
        }, 200);
      }
    });

    if (hoverCard) {
      hoverCard.addEventListener('mouseleave', () => {
        setTimeout(() => {
          if (!document.querySelector('.bilingual-replaced:hover')) {
            hideHoverCard();
          }
        }, 200);
      });
    }
  }

  function observeDOMChanges() {
    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        if (mutation.type === 'childList') {
          mutation.addedNodes.forEach((node) => {
            if (node.nodeType === Node.ELEMENT_NODE) {
              processElement(node);
            } else if (node.nodeType === Node.TEXT_NODE) {
              processTextNode(node);
            }
          });
        }
      });
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true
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
    if (settings.enabled) {
      processElement(document.body);
      initEventListeners();
      observeDOMChanges();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
