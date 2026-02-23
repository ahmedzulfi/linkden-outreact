# Complete Source Code for LinkedIn Outreach


## backend/models/Profile.js

```js

const mongoose = require('mongoose');

const ProfileSchema = new mongoose.Schema({
  name: { type: String, required: true },
  url: { type: String, required: true, unique: true },
  headline: { type: String, default: '' },
  status: { type: String, enum: ['scraped', 'sent', 'pending', 'accepted', 'replied', 'messaged'], default: 'scraped' },
  scrapedAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('Profile', ProfileSchema);



```


## backend/index.js

```js

const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
require('dotenv').config();

const Profile = require('./models/Profile');

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

// MongoDB Connection
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/linkedin_outreach';
mongoose.connect(MONGODB_URI)
  .then(() => console.log('MongoDB Connected'))
  .catch(err => console.error('MongoDB Connection Error:', err));

// Routes
// 1. Bulk Save Profiles (Scraped)
app.post('/api/profiles/bulk', async (req, res) => {
  try {
    const { profiles } = req.body;
    const results = await Promise.all(profiles.map(async (p) => {
      const updateData = { name: p.name, url: p.url };
      if (p.headline) updateData.headline = p.headline;
      if (p.status) updateData.status = p.status;
      
      return Profile.findOneAndUpdate(
        { url: p.url },
        { ...updateData, updatedAt: Date.now() },
        { upsert: true, new: true }
      );
    }));
    res.json({ message: 'Profiles synced successfully', count: results.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2. Get All Profiles
app.get('/api/profiles', async (req, res) => {
  try {
    const profiles = await Profile.find().sort({ scrapedAt: -1 });
    res.json(profiles);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. Update Profile Status
app.patch('/api/profiles/:id', async (req, res) => {
  try {
    const { status } = req.body;
    const profile = await Profile.findByIdAndUpdate(req.params.id, { status, updatedAt: Date.now() }, { new: true });
    res.json(profile);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});


```


## backend/package.json

```json

{
  "name": "backend",
  "version": "1.0.0",
  "description": "",
  "main": "index.js",
  "scripts": {
    "start": "node index.js",
    "test": "echo \"Error: no test specified\" && exit 1"
  },
  "keywords": [],
  "author": "",
  "license": "ISC",
  "dependencies": {
    "cors": "^2.8.6",
    "dotenv": "^17.3.1",
    "express": "^5.2.1",
    "mongoose": "^9.2.1"
  }
}


```


## extension/background.js

```js

chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((error) => console.error(error));

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'scrapedData') {
    // Send data to backend
    fetch('http://localhost:5000/api/profiles/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profiles: message.data })
    })
    .then(response => response.json())
    .then(data => sendResponse({ success: true, data }))
    .catch(error => sendResponse({ success: false, error: error.message }));
    return true; // Keep message channel open for async response
  }
});


```


## extension/content.js

```js

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'scrape') {
    const profiles = [];
    const seenUrls = new Set();
    
    // Broad search for any profile links on the page
    const allLinks = Array.from(document.querySelectorAll('a[href*="/in/"]'));
    
    allLinks.forEach(link => {
      try {
        let url = link.href.split('?')[0]; // Clean URL
        if (url.endsWith('/')) url = url.slice(0, -1); // Remove trailing slash
        
        if (!seenUrls.has(url)) {
          // Try to find a name near this link
          // Often the name is inside the link or in a sibling/parent
          let name = link.innerText.trim();
          
          // If name is just "View Profile" or empty, try to find a better one
          if (!name || name.toLowerCase().includes('view profile') || name.length < 2) {
             const parent = link.closest('.reusable-search__result-container, .entity-result, li, div[class*="result"]');
             if (parent) {
                const nameNode = parent.querySelector('span[aria-hidden="true"], .entity-result__title-text, h3');
                if (nameNode) name = nameNode.innerText.trim();
             }
          }

          // Clean up name (LinkedIn names often have 'View \n' or titles)
          name = name.split('\n')[0].replace(/View\s/g, '').trim();

          // Attempt to extract headline/subtitle
          let headline = '';
          const parentBlock = link.closest('.reusable-search__result-container, .entity-result, li');
          if (parentBlock) {
             // Look for common subtitle classes
             const subtitleNode = parentBlock.querySelector('.entity-result__primary-subtitle, .entity-result__summary');
             if (subtitleNode) {
               headline = subtitleNode.innerText.trim().split('\n')[0];
             }
          }

          if (name && name.length > 2 && !name.includes('LinkedIn Member') ) {
            profiles.push({ name, url, headline });
            seenUrls.add(url);
          }
        }
      } catch (err) {
        console.error('Error scraping link:', err);
      }
    });
    
    sendResponse({ data: profiles });
    return true;
  }

  if (message.action === 'scrapeSent') {
    const sentProfiles = [];
    // The "Sent Invitations" page uses this structure
    const items = Array.from(document.querySelectorAll('main#workspace a[href*="/in/"]:not(:has(img))'));
    
    items.forEach(el => {
      const name = el.innerText.trim();
      let url = el.href.split('?')[0];
      if (url.endsWith('/')) url = url.slice(0, -1);
      
      if (name && url && !sentProfiles.find(p => p.url === url)) {
        sentProfiles.push({ name, url, status: 'sent' });
      }
    });
    console.log(`Scraped ${sentProfiles.length} sent invitations`);
    sendResponse({ data: sentProfiles });
    return true;
  }

  if (message.action === 'scrapeReplied') {
    const repliedProfiles = [];
    // The Messaging page list
    const items = Array.from(document.querySelectorAll('.msg-conversation-listitem__link'));
    
    items.forEach(item => {
      try {
        const nameNode = item.querySelector('.msg-conversation-listitem__participant-names');
        const snippetNode = item.querySelector('.msg-conversation-card__message-snippet');
        const urlNode = item.getAttribute('href'); // Often starts with /messaging/thread/
        
        if (nameNode && snippetNode) {
          let name = nameNode.innerText.trim();
          // Clean up name if it has unread counts or other garbage
          name = name.split('\n')[0].trim();
          
          const snippet = snippetNode.innerText.trim();
          
          // If the snippet doesn't start with "You:", we assume they replied/sent the last message
          if (!snippet.startsWith('You:')) {
            repliedProfiles.push({ name, threadUrl: urlNode, status: 'replied' });
          }
        }
      } catch (e) {
        console.error('Error parsing conversation item', e);
      }
    });
    console.log(`Scraped ${repliedProfiles.length} replied conversations`);
    sendResponse({ data: repliedProfiles });
    return true;
  }

  // Shared helper for reliable clicking across all LinkedIn UI variations
  const dispatchAggressiveClick = (btn) => {
    if (!btn) return;
    const eventDefaults = { bubbles: true, cancelable: true, view: window, buttons: 1 };
    
    // Batch 1: Pointer events (Modern React/Redux apps often listen for these)
    btn.dispatchEvent(new PointerEvent('pointerdown', { ...eventDefaults, pointerType: 'mouse' }));
    btn.dispatchEvent(new PointerEvent('pointerup', { ...eventDefaults, pointerType: 'mouse' }));
    
    // Batch 2: Mouse events (Standard legacy support)
    btn.dispatchEvent(new MouseEvent('mousedown', eventDefaults));
    btn.dispatchEvent(new MouseEvent('mouseup', eventDefaults));
    
    // Batch 3: Native click as final trigger
    btn.click();
  };

  if (message.action === 'connect') {
    console.log('Connect action received. Starting detection loop...');
    
    let attempts = 0;
    const MAX_PAGE_ATTEMPTS = 5;
    
    async function findButtonsOnPage() {
      // 1. Target profile header areas broadly
      const topCard = document.querySelector('main section.artdeco-card, main .pv-top-card, main section:first-of-type, [role="toolbar"], .pv-profile-header-view, .pv-top-card--v2');
      const searchArea = topCard || document;

      const allButtons = Array.from(searchArea.querySelectorAll('button, a'));
      
      // Filter out carousel/recommendation buttons
      const elements = allButtons.filter(el => {
          const carousel = el.closest('.carousel, [data-testid="carousel"], .artdeco-carousel, .pv-post-connect-drawer, [data-view-name="cohort-card"]');
          const similarSection = el.closest('section')?.innerText?.toLowerCase().includes('similar to') || 
                               el.closest('section')?.innerText?.toLowerCase().includes('also viewed') ||
                               el.closest('section')?.innerText?.toLowerCase().includes('people you may know');
          return !carousel && !similarSection;
      });

      console.log(`[Attempt ${attempts+1}] Found ${elements.length} possible action elements in target area.`);

      // 2. Check for "Pending" status first (already sent)
      const isPending = elements.find(el => {
        const text = el.innerText.trim();
        const ariaLabel = (el.getAttribute('aria-label') || '').toLowerCase();
        return text === 'Pending' || ariaLabel.includes('pending') || ariaLabel.includes('invitation sent');
      });

      if (isPending) {
        console.log('Profile is already in Pending status. Reporting success.');
        sendResponse({ success: true, reason: 'Already in Pending status' });
        return true;
      }

      // 3. Strategy A: Direct Connect button
      let connectTrigger = elements.find(el => {
        const text = el.innerText.trim();
        const ariaLabel = (el.getAttribute('aria-label') || '').toLowerCase();
        // Exact "Connect" text or aria-label containing "to connect" but NOT "Invite ... to connect"
        return text === 'Connect' || (ariaLabel.includes('to connect') && !ariaLabel.includes('invite ') && !ariaLabel.includes('suggested'));
      });

      if (connectTrigger) {
        console.log('Found visible Connect button, clicking aggressively...');
        dispatchAggressiveClick(connectTrigger);
        handleConnectPopup(sendResponse);
        return true;
      }

      // 4. Strategy B: More button menu
      const moreBtn = elements.find(el => {
        const text = el.innerText.trim();
        const ariaLabel = (el.getAttribute('aria-label') || '').toLowerCase();
        return (el.tagName === 'BUTTON' || el.role === 'button') && (text === 'More' || ariaLabel === 'more' || ariaLabel === 'open profile actions menu');
      });
      
      if (moreBtn) {
        console.log('Found "More" button. Checking menu status...');
        const isExpanded = moreBtn.getAttribute('aria-expanded') === 'true';
        
        if (!isExpanded) {
           console.log('Clicking More button aggressively...');
           dispatchAggressiveClick(moreBtn);
        }
        
        // Wait longer (1.5s) for the dropdown to render fully
        setTimeout(() => {
          const menuItems = Array.from(document.querySelectorAll('div[role="menu"] a, div[role="menu"] div[role="menuitem"], a[role="menuitem"], .artdeco-dropdown__item, .pvs-overflow-menu-item'));
          console.log(`Found ${menuItems.length} items in the More menu.`);
          
          const menuConnect = menuItems.find(el => {
            const text = el.innerText.trim();
            const href = el.getAttribute('href') || '';
            const aria = (el.getAttribute('aria-label') || '').toLowerCase();
            return text === 'Connect' || href.includes('/custom-invite/') || aria.includes('to connect');
          });
          
          if (menuConnect) {
            console.log('Found Connect in More menu, clicking aggressively...');
            dispatchAggressiveClick(menuConnect);
            handleConnectPopup(sendResponse);
          } else {
            console.warn('Connect option not found in the More menu dropdown.');
          }
        }, 1500);
        return true; 
      }
      
      return false; // Not found this attempt
    }

    const interval = setInterval(async () => {
       attempts++;
       const found = await findButtonsOnPage();
       if (found || attempts >= MAX_PAGE_ATTEMPTS) {
          clearInterval(interval);
          if (!found) {
             console.error('FAILED: No Connect or More button found after retries.');
             sendResponse({ success: false, reason: 'No Connect or More button found on this profile header. Check if you are already connected.' });
          }
       }
    }, 2000);

    return true;
  }

  function handleConnectPopup(sendResponse) {
    console.log('Connect popup handler started');
    const MAX_ATTEMPTS = 25;
    let attempts = 0;

    const interval = setInterval(() => {
      attempts++;

      // 1. Target visible modals only to avoid stale overlays
      const modal = Array.from(document.querySelectorAll('.artdeco-modal, .send-invite, [data-test-modal-id="send-invite-modal"]'))
        .find(el => {
          const style = window.getComputedStyle(el);
          return style.display !== 'none' && style.visibility !== 'hidden' && el.offsetHeight > 0;
        });

      if (modal) {
        // 2. Check for "Email Required" block
        const modalText = modal.innerText.toLowerCase();
        const hasEmailInput = modal.querySelector('input[type="email"], input[name="email"]');
        if (hasEmailInput || modalText.includes('enter an email') || modalText.includes('verify you know this person')) {
          clearInterval(interval);
          console.warn('Connect blocked: LinkedIn is asking for person\'s email');
          sendResponse({ success: false, reason: 'Email required by LinkedIn security' });
          return;
        }

        const buttons = Array.from(modal.querySelectorAll('button'));
        
        console.log(`[Attempt ${attempts}] Modal found. Buttons:`, buttons.map(b => `"${b.innerText.trim()}" (aria: "${b.getAttribute('aria-label')}")`));

        let targetBtn = null;

        // Strategy 1: "Send without a note" (The priority)
        targetBtn = buttons.find(b => {
          const aria = (b.getAttribute('aria-label') || '').toLowerCase().trim();
          const text = (b.innerText || '').toLowerCase().trim();
          return aria === 'send without a note' || text.includes('without a note');
        });

        // Strategy 2: "Send now" or "Send" (if no note option)
        if (!targetBtn) {
          targetBtn = buttons.find(b => {
            const text = (b.innerText || '').toLowerCase().trim();
            const aria = (b.getAttribute('aria-label') || '').toLowerCase().trim();
            // Look for primary action that isn't "Add a note"
            return (text === 'send now' || text === 'send') && !text.includes('add a note') && aria !== 'add a note';
          });
        }

        // Strategy 3: Fallback to the primary button in a simple "Send?" modal
        if (!targetBtn && (modalText.includes('invitation') || modal.classList.contains('send-invite'))) {
           const primary = modal.querySelector('button.artdeco-button--primary');
           if (primary && !primary.innerText.toLowerCase().includes('add a note')) {
             targetBtn = primary;
             console.log('Falling back to primary button in connect context');
           }
        }

        if (targetBtn && !targetBtn.disabled) {
          clearInterval(interval);
          const btnName = targetBtn.innerText.trim() || targetBtn.getAttribute('aria-label') || 'Target Button';
          console.log('Target button confirmed:', btnName);
          
          try { targetBtn.focus(); } catch(e){}

          // Pulse the unified aggressive click strategy
          dispatchAggressiveClick(targetBtn);
          console.log(`Aggressive click dispatched to modal button: ${btnName}`);

          // Double-check: If modal is still open after 1000ms, try one more native click
          setTimeout(() => {
            if (document.body.contains(modal)) {
               console.log('Modal still present, attempting final fallback click...');
               try { targetBtn.click(); } catch(e){}
            }
            sendResponse({ success: true });
          }, 1000);

        } else if (targetBtn && targetBtn.disabled) {
          console.log('Target button found but it is currently DISABLED');
        }
      } else {
        console.log(`Waiting for modal... (attempt ${attempts}/${MAX_ATTEMPTS})`);
      }

      if (attempts >= MAX_ATTEMPTS) {
        clearInterval(interval);
        console.log('TIMED OUT: Modal or button never appeared/became active');
        sendResponse({ success: false, reason: 'Modal or "Send" button failed to appear' });
      }

    }, 800); // Slightly faster interval for responsiveness
  }

  if (message.action === 'sendMessage') {
    const { text } = message;
    
    // Scope to top card to prevent messaging the wrong person or sending post!
    const topCard = document.querySelector('main section.artdeco-card, main .pv-top-card, main section:first-of-type');
    const searchArea = topCard || document;
    
    // 1. Look for Message button ONLY in the top card
    const elements = Array.from(searchArea.querySelectorAll('button, a'));
    const messageBtn = elements.find(b => b.innerText.trim() === 'Message' || (b.getAttribute('aria-label') && b.getAttribute('aria-label').includes('Message')));
    
    if (messageBtn) {
      messageBtn.click();
      
      // 2. Wait for message box to appear
      setTimeout(() => {
        const msgBox = document.querySelector('.msg-form__contenteditable');
        if (msgBox) {
          msgBox.innerHTML = `<p>${text}</p>`;
          msgBox.dispatchEvent(new Event('input', { bubbles: true }));
          
          setTimeout(() => {
            const sendBtn = document.querySelector('.msg-form__send-button');
            if (sendBtn) {
              sendBtn.click();
              sendResponse({ success: true });
            } else {
              sendResponse({ success: false, reason: 'Inner send button not found' });
            }
          }, 2000);
        } else {
          sendResponse({ success: false, reason: 'Message box not found' });
        }
      }, 2000);
    } else {
      sendResponse({ success: false, reason: 'Message button not found (maybe not connected)' });
    }
    return true;
  }
});


```


## extension/manifest.json

```json

{
  "manifest_version": 3,
  "name": "LinkedIn Outreach Sidebar",
  "version": "1.0",
  "description": "Scrape profiles, send connection requests, and messages.",
  "permissions": [
    "sidePanel",
    "activeTab",
    "scripting",
    "storage"
  ],
  "host_permissions": [
    "*://*.linkedin.com/*",
    "http://127.0.0.1:5000/*",
    "http://localhost:5000/*"
  ],
  "background": {
    "service_worker": "background.js"
  },
  "side_panel": {
    "default_path": "sidepanel.html"
  },
  "action": {
    "default_title": "Open Side Panel"
  },
  "content_scripts": [
    {
      "matches": ["*://*.linkedin.com/*"],
      "js": ["content.js"]
    }
  ],
  "icons": {
    "48": "icons/icon48.png",
    "128": "icons/icon128.png"
  }
}


```


## extension/sidepanel.html

```html

<!doctype html>
<html>
  <head>
    <title>LinkedIn Outreach</title>
    <style>
      :root {
        --primary: #0a66c2;
        --bg: #f3f2ef;
        --text: #000000;
        --card-bg: #ffffff;
      }
      body {
        font-family:
          -apple-system, system-ui, BlinkMacSystemFont, "Segoe UI", Roboto,
          "Helvetica Neue", "Fira Sans", Ubuntu, Oxygen, "Oxygen Sans",
          Cantarell, "Droid Sans", "Apple Color Emoji", "Segoe UI Emoji",
          "Segoe UI Symbol", "Lucida Grande", Helvetica, Arial, sans-serif;
        background-color: var(--bg);
        color: var(--text);
        margin: 0;
        padding: 16px;
      }
      .header {
        display: flex;
        align-items: center;
        gap: 10px;
        margin-bottom: 20px;
      }
      .header h1 {
        font-size: 18px;
        margin: 0;
        color: var(--primary);
      }
      .tabs {
        display: flex;
        border-bottom: 1px solid #ddd;
        margin-bottom: 16px;
      }
      .tab {
        flex: 1;
        padding: 10px;
        text-align: center;
        cursor: pointer;
        font-weight: 600;
        font-size: 14px;
        border-bottom: 2px solid transparent;
      }
      .tab.active {
        color: var(--primary);
        border-bottom-color: var(--primary);
      }
      .section {
        display: none;
      }
      .section.active {
        display: block;
      }
      .card {
        background: var(--card-bg);
        border-radius: 8px;
        padding: 16px;
        box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.08);
        margin-bottom: 16px;
      }
      button {
        width: 100%;
        background: var(--primary);
        color: white;
        border: none;
        padding: 10px;
        border-radius: 20px;
        font-weight: 600;
        cursor: pointer;
        margin-top: 10px;
      }
      button:hover {
        background: #004182;
      }
      .profile-list {
        max-height: 300px;
        overflow-y: auto;
        margin-top: 10px;
      }
      .profile-item {
        padding: 8px;
        border-bottom: 1px solid #eee;
        font-size: 13px;
      }
      #status {
        font-size: 12px;
        color: #666;
        margin-top: 8px;
      }
    </style>
  </head>
  <body>
    <div class="header">
      <h1>Outreach Sidebar</h1>
    </div>

    <div class="tabs">
      <div class="tab active" data-target="scrape-section">Scrape</div>
      <div class="tab" data-target="connect-section">Connect</div>
      <div class="tab" data-target="message-section">Message</div>
      <div class="tab" data-target="crm-section">CRM</div>
    </div>

    <div id="scrape-section" class="section active">
      <div class="card">
        <p>Go to LinkedIn search results page and click Scrape.</p>
        <p style="font-size: 11px; color: #666; font-style: italic;">Tip: Click the "People" filter for best results.</p>
        <button id="scrape-btn">Scrape Profiles</button>
        <div id="scrape-status"></div>
        <div class="profile-list" id="scraped-list"></div>
      </div>
    </div>

    <div id="connect-section" class="section">
      <div class="card">
        <p>Send connection requests to scraped profiles.</p>
        <input type="file" id="csv-upload" accept=".csv" style="margin-bottom: 10px; width: 100%;">
        <button id="fetch-profiles-btn">Fetch from DB</button>
        <button id="connect-btn">Start Connecting</button>
        <div id="connect-status"></div>
        <div class="profile-list" id="connect-list"></div>
      </div>
    </div>

    <div id="message-section" class="section">
      <div class="card">
        <p>Send messages to accepted connections.</p>
        <textarea
          id="message-text"
          placeholder="Enter your message here..."
          style="width: 100%; height: 80px; margin-bottom: 10px"
        ></textarea>
        <button id="message-btn">Send Messages</button>
        <div id="message-status"></div>
      </div>
    </div>

    <div id="crm-section" class="section">
      <div class="card">
        <p style="margin-top: 0;">Manage your leads and their statuses.</p>
        <div style="display: flex; gap: 8px; margin-bottom: 12px; flex-wrap: wrap;">
          <button id="refresh-crm-btn" style="flex: 1; margin: 0;">Refresh DB</button>
          <button id="sync-sent-btn" style="flex: 1; margin: 0; background: #f59e0b;">Sync Sent</button>
          <button id="sync-replied-btn" style="flex: 1; margin: 0; background: #10b981;">Sync Replies</button>
        </div>
        <div id="crm-status" style="font-size: 12px; color: #666; margin-bottom: 8px;"></div>
        <div class="table-container" style="max-height: 400px; overflow-y: auto;">
          <table style="width: 100%; border-collapse: collapse; font-size: 12px; text-align: left;">
            <thead>
              <tr style="border-bottom: 2px solid #ddd;">
                <th style="padding: 8px;">Name</th>
                <th style="padding: 8px;">Headline</th>
                <th style="padding: 8px;">Status</th>
                <th style="padding: 8px;">Added</th>
                <th style="padding: 8px;">Link</th>
              </tr>
            </thead>
            <tbody id="crm-table-body">
              <!-- CRM rows will be injected here -->
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <script src="sidepanel.js"></script>
  </body>
</html>


```


## extension/sidepanel.js

```js

document.querySelectorAll('.tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
    
    tab.classList.add('active');
    const targetId = tab.dataset.target;
    document.getElementById(targetId).classList.add('active');
    
    // Auto-refresh CRM data when tab is clicked
    if (targetId === 'crm-section') {
      fetchCRMData();
    }
  });
});

document.getElementById('scrape-btn').addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  
  if (!tab || !tab.url.includes('linkedin.com/search')) {
    alert('Please go to a LinkedIn search page first.');
    return;
  }

  document.getElementById('scrape-status').innerText = 'Scraping...';
  
  try {
    // Attempt to send message
    const response = await sendMessagePromise(tab.id, { action: 'scrape' });
    handleScrapeResponse(response);
  } catch (err) {
    if (err.message.includes('Could not establish connection')) {
      // Content script might not be injected, try injecting it
      document.getElementById('scrape-status').innerText = 'Re-initializing scraper...';
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ['content.js']
        });
        // Try again after injection
        const retryResponse = await sendMessagePromise(tab.id, { action: 'scrape' });
        handleScrapeResponse(retryResponse);
      } catch (injectErr) {
        document.getElementById('scrape-status').innerText = 'Error: ' + injectErr.message;
      }
    } else {
      document.getElementById('scrape-status').innerText = 'Error: ' + err.message;
    }
  }
});

function sendMessagePromise(tabId, message) {
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tabId, message, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(response);
      }
    });
  });
}

function handleScrapeResponse(response) {
  if (response && response.data) {
    chrome.runtime.sendMessage({ action: 'scrapedData', data: response.data }, (bgResponse) => {
      if (bgResponse.success) {
        document.getElementById('scrape-status').innerText = `Successfully scraped ${response.data.length} profiles.`;
        displayProfiles(response.data);
      } else {
        document.getElementById('scrape-status').innerText = 'Backend Error: ' + bgResponse.error;
      }
    });
  } else {
    document.getElementById('scrape-status').innerText = 'No data found.';
  }
}

let profilesToConnect = [];

document.getElementById('fetch-profiles-btn').addEventListener('click', async () => {
  try {
    const response = await fetch('http://127.0.0.1:5000/api/profiles');
    const data = await response.json();
    // Only connect with people who haven't been sent a request yet
    profilesToConnect = data.filter(p => !['sent', 'pending', 'accepted', 'replied', 'messaged'].includes(p.status));
    displayConnectList(profilesToConnect);
    document.getElementById('connect-status').innerText = `Fetched ${profilesToConnect.length} new profiles.`;
  } catch (err) {
    document.getElementById('connect-status').innerText = 'Error fetching profiles: ' + err.message;
  }
});

function displayProfiles(profiles) {
  const list = document.getElementById('scraped-list');
  list.innerHTML = '';
  profiles.forEach(p => {
    const item = document.createElement('div');
    item.className = 'profile-item';
    item.innerText = `${p.name} - ${p.url}`;
    list.appendChild(item);
  });
}

document.getElementById('csv-upload').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  
  const reader = new FileReader();
  reader.onload = (event) => {
    const text = event.target.result;
    const lines = text.split('\n');
    profilesToConnect = lines.map(line => {
      const parts = line.split(',');
      if (parts.length >= 2) {
        return { name: parts[0].trim(), url: parts[1].trim() };
      }
      return null;
    }).filter(p => p && p.url.includes('linkedin.com/in/'));
    
    displayConnectList(profilesToConnect);
    document.getElementById('connect-status').innerText = `Loaded ${profilesToConnect.length} profiles from CSV.`;
  };
  reader.readAsText(file);
});

function displayConnectList(profiles) {
  const list = document.getElementById('connect-list');
  list.innerHTML = '';
  profiles.forEach(p => {
    const item = document.createElement('div');
    item.className = 'profile-item';
    item.innerText = `${p.name} - ${p.url}`;
    list.appendChild(item);
  });
}

document.getElementById('connect-btn').addEventListener('click', async () => {
  if (profilesToConnect.length === 0) {
    alert('No profiles to connect.');
    return;
  }
  
  // Get the current active tab to reuse it
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!activeTab) {
    alert('No active tab found.');
    return;
  }
  
  for (const profile of profilesToConnect) {
    document.getElementById('connect-status').innerText = `Connecting to ${profile.name}...`;
    
    // 1. Navigate active tab to profile url
    await chrome.tabs.update(activeTab.id, { url: profile.url });
    
    // 2. Wait for load
    await new Promise(resolve => setTimeout(resolve, 10000)); // Increased wait for profile load
    
    // 3. Click connect
    await new Promise(resolve => {
      chrome.tabs.sendMessage(activeTab.id, { action: 'connect' }, async (response) => {
        if (response && response.success) {
          // Update status in DB only on success
          if (profile._id) {
            fetch(`http://127.0.0.1:5000/api/profiles/${profile._id}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ status: 'sent' })
            }).then(() => {
               document.getElementById('connect-status').innerText = `Successfully sent to ${profile.name}`;
            });
          }
        } else {
            const reason = response ? response.reason : 'No response from content script (page might not be fully loaded)';
            console.warn(`Connect failed for ${profile.name}. Reason: ${reason}`);
            document.getElementById('connect-status').innerText = `Skipped ${profile.name}: ${reason}`;
            // Optional: Briefly pause so the user can read the error before moving on
            await new Promise(r => setTimeout(r, 2000));
        }
        resolve();
      });
    });
    
    // 4. Safe Delay between sending requests
    document.getElementById('connect-status').innerText = `Waiting 12 seconds before next profile...`;
    await new Promise(resolve => setTimeout(resolve, 12000)); 
  }
  document.getElementById('connect-status').innerText = 'Finished connection requests.';
});

// --- CRM Logic ---
document.getElementById('refresh-crm-btn').addEventListener('click', fetchCRMData);

document.getElementById('sync-sent-btn').addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.url.includes('linkedin.com/mynetwork/invitation-manager/sent')) {
    alert('Please go to LinkedIn > My Network > Sent Invitations page first.');
    return;
  }
  
  const statusEl = document.getElementById('crm-status');
  statusEl.innerText = 'Syncing sent connections...';
  
  chrome.tabs.sendMessage(tab.id, { action: 'scrapeSent' }, (response) => {
    if (response && response.data) {
      chrome.runtime.sendMessage({ action: 'scrapedData', data: response.data }, (bgResponse) => {
        if (bgResponse.success) {
          statusEl.innerText = `Synced ${response.data.length} sent profiles.`;
          fetchCRMData();
        } else {
          statusEl.innerText = 'Error: ' + bgResponse.error;
        }
      });
    } else {
      statusEl.innerText = 'Failed to get data from page. Refresh and try again.';
    }
  });
});

document.getElementById('sync-replied-btn').addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.url.includes('linkedin.com/messaging')) {
    alert('Please go to the LinkedIn Messaging page first.');
    return;
  }
  
  const statusEl = document.getElementById('crm-status');
  statusEl.innerText = 'Syncing replies...';
  
  chrome.tabs.sendMessage(tab.id, { action: 'scrapeReplied' }, (response) => {
    if (response && response.data) {
      chrome.runtime.sendMessage({ action: 'scrapedData', data: response.data }, (bgResponse) => {
        if (bgResponse.success) {
          statusEl.innerText = `Synced ${response.data.length} replied conversations.`;
          fetchCRMData();
        } else {
          statusEl.innerText = 'Error: ' + bgResponse.error;
        }
      });
    } else {
      statusEl.innerText = 'Failed to get data from page. Refresh and try again.';
    }
  });
});

async function fetchCRMData() {
  const btn = document.getElementById('refresh-crm-btn');
  btn.innerText = 'Refreshing...';
  
  try {
    const response = await fetch('http://127.0.0.1:5000/api/profiles');
    const data = await response.json();
    renderCRMTable(data);
    btn.innerText = 'Refresh CRM Data';
  } catch (err) {
    btn.innerText = 'Error fetching data';
    console.error('CRM Fetch Error:', err);
    setTimeout(() => btn.innerText = 'Refresh CRM Data', 3000);
  }
}

function renderCRMTable(profiles) {
  const tbody = document.getElementById('crm-table-body');
  tbody.innerHTML = ''; // clear existing
  
  // Sort by newest first
  profiles.sort((a, b) => new Date(b.createdAt || b.updatedAt) - new Date(a.createdAt || a.updatedAt));

  profiles.forEach(p => {
    const tr = document.createElement('tr');
    tr.style.borderBottom = '1px solid #eee';
    
    let statusColor = '#666';
    if (p.status === 'pending') statusColor = '#f59e0b';
    if (p.status === 'accepted') statusColor = '#10b981';
    if (p.status === 'messaged') statusColor = '#3b82f6';

    const dateAdded = p.scrapedAt ? new Date(p.scrapedAt).toLocaleDateString() : 'N/A';
    
    tr.innerHTML = `
      <td style="padding: 8px; max-width: 120px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${p.name}">
        ${p.name}
      </td>
      <td style="padding: 8px; max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #555;" title="${p.headline || ''}">
        ${p.headline || '-'}
      </td>
      <td style="padding: 8px;">
        <span style="background: ${statusColor}20; color: ${statusColor}; border: 1px solid ${statusColor}50; padding: 2px 6px; border-radius: 4px; font-weight: 600; text-transform: capitalize;">
          ${p.status}
        </span>
      </td>
      <td style="padding: 8px; color: #666;">
        ${dateAdded}
      </td>
      <td style="padding: 8px;">
        <a href="${p.url || p.threadUrl || '#'}" target="_blank" style="color: var(--primary); text-decoration: none;">View</a>
      </td>
    `;
    tbody.appendChild(tr);
  });
}

document.getElementById('message-btn').addEventListener('click', async () => {
  const text = document.getElementById('message-text').value;
  if (!text) {
    alert('Please enter a message.');
    return;
  }
  
  // Fetch accepted profiles
  try {
    const response = await fetch('http://127.0.0.1:5000/api/profiles');
    const data = await response.json();
    const toMessage = data.filter(p => p.status === 'accepted' || p.status === 'pending');
    
    for (const profile of toMessage) {
      document.getElementById('message-status').innerText = `Sending message to ${profile.name}...`;
      
      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      await chrome.tabs.update(activeTab.id, { url: profile.url });
      await new Promise(resolve => setTimeout(resolve, 8000));
      
      await new Promise(resolve => {
        chrome.tabs.sendMessage(activeTab.id, { action: 'sendMessage', text }, async (response) => {
          if (response && response.success) {
            fetch(`http://127.0.0.1:5000/api/profiles/${profile._id}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ status: 'messaged' })
            });
          }
          resolve();
        });
      });
      
      await new Promise(resolve => setTimeout(resolve, 3000));
    }
    document.getElementById('message-status').innerText = 'Finished sending messages.';
  } catch (err) {
    document.getElementById('message-status').innerText = 'Error: ' + err.message;
  }
});


```

