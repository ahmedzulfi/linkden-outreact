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
