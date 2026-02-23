console.log('%c L-OUTREACH: Content Script Loaded (v5.0)', 'background: #e11d48; color: white; font-weight: bold; padding: 4px;');

// Deep Shadow DOM Piercer
function findAllButtonsDeep(root = document, allButtons = []) {
  const elements = root.querySelectorAll('*');
  for (const el of elements) {
    if (el.tagName === 'BUTTON' || (el.tagName === 'A' && el.role === 'button')) {
      allButtons.push(el);
    }
    if (el.shadowRoot) {
      findAllButtonsDeep(el.shadowRoot, allButtons);
    }
  }
  return allButtons;
}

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
    console.log('Connect popup handler started (Shadow-Piercing Mode v5.0)');
    const MAX_DURATION = 15000; 
    const startTime = Date.now();
    let clickLoop = null;
    let mainInterval = null;

    mainInterval = setInterval(() => {
      const elapsed = Date.now() - startTime;
      
      // 1. Get ALL buttons, even those in Shadow Roots
      const allPossibleButtons = findAllButtonsDeep();
      
      // 2. Filter for buttons that are "Modal-ish" (Centered, High Z-Index, Visible)
      const modalishButtons = allPossibleButtons.filter(btn => {
        const style = window.getComputedStyle(btn);
        const rect = btn.getBoundingClientRect();
        const isVisible = style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0;
        if (!isVisible) return false;

        // Is it centered in the viewport? (Most modals are)
        const isCentered = rect.top > 50 && rect.left > window.innerWidth * 0.1;
        // Don't target buttons inside the profile header (which we just clicked)
        const isMainHeader = btn.closest('section.artdeco-card, .pv-top-card');
        
        return isCentered && !isMainHeader;
      });

      // 3. Identification Strategy
      let targetBtn = modalishButtons.find(btn => {
        const text = (btn.innerText || '').toLowerCase().trim();
        const aria = (btn.getAttribute('aria-label') || '').toLowerCase();
        return text.includes('without a note') || aria.includes('without a note') || text === 'send now' || aria === 'send now';
      });

      // Fallback: The only primary button in the "modal" area
      if (!targetBtn) {
        targetBtn = modalishButtons.find(btn => btn.classList.contains('artdeco-button--primary') && btn.innerText.toLowerCase().includes('send'));
      }

      if (targetBtn && !targetBtn.disabled) {
        // VISUAL DEBUGGING (v5.0 is Cyan)
        targetBtn.style.outline = '10px solid #06b6d4'; 
        targetBtn.style.boxShadow = '0 0 40px #06b6d4';
        targetBtn.style.zIndex = '2147483647'; // Max integer

        if (!clickLoop) {
          console.log('%c SHADOW TARGET IDENTIFIED - Pulsing v5.0 ', 'background: #06b6d4; color: black; font-weight: bold;');
          clickLoop = setInterval(() => {
            if (!document.body.contains(targetBtn) && !findAllButtonsDeep().includes(targetBtn)) {
              console.log('Target button no longer in DOM. Success.');
              clearInterval(clickLoop); clearInterval(mainInterval);
              sendResponse({ success: true });
              return;
            }
            dispatchAggressiveClick(targetBtn);
            if (Date.now() - startTime > 12000) targetBtn.click();
          }, 500);
        }
      }

      if (elapsed > MAX_DURATION) {
        clearInterval(mainInterval); if (clickLoop) clearInterval(clickLoop);
        console.error('TIMED OUT: Complete Shadow Piercing failure.');
        sendResponse({ success: false, reason: 'Modal button not found even in Shadow DOM.' });
      }
    }, 600);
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
