let settings = {
  enabled: true,
  density: 10,
  languages: ['en'],
  levels: ['高考'],
  blacklist: [],
  showPhonetic: true,
  showExample: true
};

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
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
  updateUI();
}

function updateUI() {
  document.getElementById('enableToggle').checked = settings.enabled;
  
  document.querySelectorAll('input[name="language"]').forEach(cb => {
    cb.checked = settings.languages.includes(cb.value);
  });
  
  document.querySelectorAll('input[name="level"]').forEach(cb => {
    cb.checked = settings.levels.includes(cb.value);
  });
  
  document.getElementById('densitySlider').value = settings.density;
  document.getElementById('densityValue').textContent = settings.density + '%';
  
  document.getElementById('showPhonetic').checked = settings.showPhonetic;
  document.getElementById('showExample').checked = settings.showExample;
  
  updateLevelVisibility();
  updateBlacklist();
  loadStats();
}

function updateLevelVisibility() {
  const enLevels = document.querySelector('.en-levels');
  const jaLevels = document.querySelector('.ja-levels');
  
  const enChecked = document.querySelector('input[name="language"][value="en"]').checked;
  const jaChecked = document.querySelector('input[name="language"][value="ja"]').checked;
  
  enLevels.style.opacity = enChecked ? '1' : '0.5';
  enLevels.style.pointerEvents = enChecked ? 'auto' : 'none';
  
  jaLevels.style.opacity = jaChecked ? '1' : '0.5';
  jaLevels.style.pointerEvents = jaChecked ? 'auto' : 'none';
}

async function saveSettings() {
  try {
    await chrome.storage.local.set({ settings });
    
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab) {
      chrome.tabs.sendMessage(tab.id, {
        action: 'updateSettings',
        settings: settings
      }).catch(() => {});
    }
  } catch (e) {
    console.error('保存设置失败:', e);
  }
}

async function loadStatus() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) return;
    chrome.tabs.sendMessage(tab.id, { action: 'getStatus' }, (response) => {
      if (chrome.runtime.lastError || !response) return;
      document.getElementById('replacedCount').textContent = response.replacedCount;
      document.getElementById('wordCount').textContent = response.wordCount;
    });
  } catch (e) {
    console.log('获取状态失败');
  }
}

async function loadStats() {
  try {
    const result = await chrome.storage.local.get('learningProgress');
    const progress = result.learningProgress || {};
    
    const total = Object.keys(progress).length;
    const known = Object.values(progress).filter(p => p.known).length;
    const unknown = total - known;
    const rate = total > 0 ? Math.round((known / total) * 100) : 0;
    
    document.getElementById('totalWords').textContent = total;
    document.getElementById('knownWords').textContent = known;
    document.getElementById('unknownWords').textContent = unknown;
    document.getElementById('masteryRate').textContent = rate + '%';
    
    updateTrendChart(progress);
    updateReviewList(progress);
  } catch (e) {
    console.error('加载统计数据失败:', e);
  }
}

function updateTrendChart(progress) {
  const chart = document.getElementById('trendChart');
  chart.innerHTML = '';
  
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const date = new Date();
    date.setDate(date.getDate() - i);
    days.push(date.toDateString());
  }
  
  const counts = days.map(day => {
    return Object.values(progress).filter(p => {
      const reviewDate = new Date(p.lastReview).toDateString();
      return reviewDate === day;
    }).length;
  });
  
  const maxCount = Math.max(...counts, 1);
  
  days.forEach((day, i) => {
    const bar = document.createElement('div');
    bar.className = 'chart-bar';
    bar.style.height = `${(counts[i] / maxCount) * 100}%`;
    bar.title = `${new Date(day).toLocaleDateString()}: ${counts[i]}个`;
    chart.appendChild(bar);
  });
}

function updateReviewList(progress) {
  const list = document.getElementById('reviewList');
  const now = Date.now();
  
  const reviewWords = Object.values(progress)
    .filter(p => p.nextReview <= now || !p.known)
    .sort((a, b) => (a.nextReview || 0) - (b.nextReview || 0))
    .slice(0, 10);
  
  if (reviewWords.length === 0) {
    list.innerHTML = '<p class="empty-text">暂无待复习单词</p>';
    return;
  }
  
  list.innerHTML = reviewWords.map(word => `
    <div class="review-item">
      <span class="review-word">${escapeHtml(word.word)}</span>
      <span class="review-meaning">${escapeHtml(word.original)}</span>
    </div>
  `).join('');
}

async function updateBlacklist() {
  const list = document.getElementById('blacklistList');
  
  if (settings.blacklist.length === 0) {
    list.innerHTML = '<p class="empty-text">暂无黑名单网站</p>';
    return;
  }
  
  list.innerHTML = settings.blacklist.map(site => {
    const safe = escapeHtml(site);
    return `
    <div class="blacklist-item">
      <span>${safe}</span>
      <button class="blacklist-remove" data-site="${safe}">×</button>
    </div>`;
  }).join('');
  
  list.querySelectorAll('.blacklist-remove').forEach(btn => {
    btn.addEventListener('click', async () => {
      const site = btn.dataset.site;
      settings.blacklist = settings.blacklist.filter(s => s !== site);
      await saveSettings();
      updateBlacklist();
    });
  });
}

function initEventListeners() {
  document.getElementById('enableToggle').addEventListener('change', async (e) => {
    settings.enabled = e.target.checked;
    await saveSettings();
    
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab) {
      chrome.tabs.sendMessage(tab.id, {
        action: 'toggle',
        enabled: settings.enabled
      }).catch(() => {});
    }
  });
  
  document.querySelectorAll('input[name="language"]').forEach(cb => {
    cb.addEventListener('change', async () => {
      settings.languages = Array.from(document.querySelectorAll('input[name="language"]:checked'))
        .map(c => c.value);
      updateLevelVisibility();
      await saveSettings();
    });
  });
  
  document.querySelectorAll('input[name="level"]').forEach(cb => {
    cb.addEventListener('change', async () => {
      settings.levels = Array.from(document.querySelectorAll('input[name="level"]:checked'))
        .map(c => c.value);
      await saveSettings();
    });
  });
  
  document.getElementById('densitySlider').addEventListener('input', async (e) => {
    settings.density = parseInt(e.target.value);
    document.getElementById('densityValue').textContent = settings.density + '%';
    await saveSettings();
  });
  
  document.getElementById('showPhonetic').addEventListener('change', async (e) => {
    settings.showPhonetic = e.target.checked;
    await saveSettings();
  });
  
  document.getElementById('showExample').addEventListener('change', async (e) => {
    settings.showExample = e.target.checked;
    await saveSettings();
  });
  
  document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
      
      tab.classList.add('active');
      document.getElementById(tab.dataset.tab).classList.add('active');
    });
  });
  
  document.getElementById('addBlacklist').addEventListener('click', async () => {
    const input = document.getElementById('blacklistInput');
    const site = input.value.trim();
    
    if (site && !settings.blacklist.includes(site)) {
      settings.blacklist.push(site);
      await saveSettings();
      updateBlacklist();
      input.value = '';
    }
  });
  
  document.getElementById('blacklistInput').addEventListener('keypress', async (e) => {
    if (e.key === 'Enter') {
      document.getElementById('addBlacklist').click();
    }
  });
  
  document.getElementById('exportJSON').addEventListener('click', exportJSON);
  document.getElementById('exportCSV').addEventListener('click', exportCSV);
  document.getElementById('importFile').addEventListener('change', importFile);
}

async function exportJSON() {
  try {
    const result = await chrome.storage.local.get(['settings', 'learningProgress']);
    const data = {
      settings: result.settings || settings,
      learningProgress: result.learningProgress || {},
      exportDate: new Date().toISOString()
    };
    
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bilingual-reader-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  } catch (e) {
    alert('导出失败: ' + e.message);
  }
}

async function exportCSV() {
  try {
    const result = await chrome.storage.local.get('learningProgress');
    const progress = result.learningProgress || {};
    
    let csv = 'Word,Original,Language,Level,Known,LastReview,ReviewCount\n';
    
    Object.values(progress).forEach(p => {
      csv += `"${p.word}","${p.original}","${p.lang}","${p.level}",${p.known},"${new Date(p.lastReview).toISOString()}",${p.reviewCount}\n`;
    });
    
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bilingual-reader-progress-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  } catch (e) {
    alert('导出失败: ' + e.message);
  }
}

async function importFile(e) {
  const file = e.target.files[0];
  if (!file) return;
  
  const reader = new FileReader();
  reader.onload = async (event) => {
    try {
      const content = event.target.result;
      
      if (file.name.endsWith('.json')) {
        const data = JSON.parse(content);
        if (data.settings) {
          await chrome.storage.local.set({ settings: data.settings });
        }
        if (data.learningProgress) {
          await chrome.storage.local.set({ learningProgress: data.learningProgress });
        }
      } else if (file.name.endsWith('.csv')) {
        const lines = content.split('\n');
        const progress = {};
        
        for (let i = 1; i < lines.length; i++) {
          const line = lines[i].trim();
          if (!line) continue;
          
          const match = line.match(/"([^"]+)","([^"]+)","([^"]+)","([^"]+)",(true|false),"([^"]+)",(\d+)/);
          if (match) {
            const [_, word, original, lang, level, known, lastReview, reviewCount] = match;
            const key = `${lang}_${word}`;
            progress[key] = {
              word,
              original,
              lang,
              level,
              known: known === 'true',
              lastReview: new Date(lastReview).getTime(),
              nextReview: new Date(lastReview).getTime() + 24 * 60 * 60 * 1000,
              reviewCount: parseInt(reviewCount)
            };
          }
        }
        
        await chrome.storage.local.set({ learningProgress: progress });
      }
      
      alert('导入成功！');
      await loadSettings();
      
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab) {
        chrome.tabs.sendMessage(tab.id, {
          action: 'updateSettings',
          settings: settings
        }).catch(() => {});
      }
    } catch (err) {
      alert('导入失败: ' + err.message);
    }
  };
  reader.readAsText(file);
  e.target.value = '';
}

document.addEventListener('DOMContentLoaded', () => {
  loadSettings();
  loadStatus();
  initEventListeners();
});
