import { expect, test } from '@playwright/test'
import Database from 'better-sqlite3'
import path from 'node:path'
import process from 'node:process'

async function registerAndLogin(page, name, email, role = 'Individual') {
  await page.goto('/login')
  await page.locator('.auth-tabs').getByRole('button', { name: 'Sign Up' }).click()
  await page.getByLabel('Full Name').fill(name)
  await page.getByLabel('Email Address').fill(email)
  await page.locator('#auth-password').fill('BrowserTest123!')
  await page.getByLabel('Confirm Password').fill('BrowserTest123!')
  await page.getByLabel('Account Type').selectOption(role)
  await page.getByRole('button', { name: 'Create Account' }).click()
  await expect(page.getByText('Account created successfully. You can now log in.')).toBeVisible()
  await login(page, email)
}

async function login(page, email) {
  await page.goto('/login')
  await page.locator('#auth-email').fill(email)
  await page.locator('#auth-password').fill('BrowserTest123!')
  await page.locator('.auth-form button[type="submit"]').click()
  await expect(page).toHaveURL(/\/dashboard$/)
}

async function logout(page) {
  await page.locator('.nav-logout').click()
  await expect(page).toHaveURL('/')
}

async function submitRequest(page, item, locality) {
  await page.goto('/request-help')
  await page.getByLabel('Item name').fill(item)
  await page.getByLabel('Category').selectOption('Food')
  await page.getByLabel('Quantity').fill('2 kits')
  await page.getByLabel('Locality').fill(locality)
  await page.getByRole('button', { name: 'Submit request' }).click()
  await expect(page.getByText('Help request submitted successfully.')).toBeVisible()
}

test('registration, donation, help request, activity, logout, and mobile layout work together', async ({ page }) => {
  const consoleErrors = []
  page.on('pageerror', error => consoleErrors.push(error.message))

  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Together, We Make a Difference.' })).toBeVisible()

  await page.goto('/about')
  await expect(page.getByRole('heading', { name: 'About CareConnect' })).toBeVisible()
  await page.goto('/explore')
  await expect(page.getByRole('heading', { name: 'Explore Donations' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Nearby community' })).toBeVisible()

  await page.goto('/contact')
  await page.getByLabel('Your name').fill('Browser Test Contact')
  await page.getByLabel('Email address').fill(`contact-${Date.now()}@example.test`)
  await page.getByLabel('Subject').fill('Browser test message')
  await page.locator('#contact-message').fill('Checking the CareConnect contact form.')
  await page.getByRole('button', { name: 'Send message' }).click()
  await expect(page.getByText('Your message has been received.')).toBeVisible()

  await page.goto('/forgot-password')
  await page.getByLabel('Email Address').fill(`missing-${Date.now()}@example.test`)
  await page.getByRole('button', { name: 'Request Reset Token' }).click()
  await expect(page.getByText(
    'If the account exists, password reset instructions are available.'
  )).toBeVisible()

  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Together, We Make a Difference.' })).toBeVisible()
  await page.setViewportSize({ width: 375, height: 812 })
  const hasHorizontalOverflow = await page.evaluate(() =>
    document.documentElement.scrollWidth > window.innerWidth
  )
  expect(hasHorizontalOverflow).toBe(false)

  await page.locator('.language-switcher select').selectOption('kn')
  await expect(page.getByRole('link', { name: 'ಹುಡುಕಿ' })).toBeVisible()
  await page.locator('.language-switcher select').selectOption('en')

  await page.getByRole('link', { name: 'Login / Sign Up' }).click()
  await page.locator('.auth-tabs').getByRole('button', { name: 'Sign Up' }).click()
  await page.getByLabel('Full Name').fill('Browser Test Member')
  const email = `browser-${Date.now()}@example.test`
  await page.getByLabel('Email Address').fill(email)

  const password = page.locator('#auth-password')
  await password.fill('BrowserTest123!')
  const passwordToggle = page.locator('.password-field').first().getByRole('button')
  await passwordToggle.click()
  await expect(password).toHaveAttribute('type', 'text')
  await passwordToggle.click()
  await expect(password).toHaveAttribute('type', 'password')

  await page.getByLabel('Confirm Password').fill('BrowserTest123!')
  await page.getByLabel('Account Type').selectOption('Individual')
  await page.getByRole('button', { name: 'Create Account' }).click()
  await expect(page.getByText('Account created successfully. You can now log in.')).toBeVisible()

  await page.locator('.auth-tabs').getByRole('button', { name: 'Login' }).click()
  await page.getByLabel('Email Address').fill(email)
  await page.locator('#auth-password').fill('BrowserTest123!')
  await page.getByRole('button', { name: 'Login to CareConnect' }).click()
  await expect(page).toHaveURL(/\/dashboard$/)
  await expect(page.getByRole('heading', { name: 'Welcome, Browser Test Member' })).toBeVisible()

  await page.getByRole('link', { name: 'Donate', exact: true }).click()
  await page.locator('.language-switcher select').selectOption('kn')
  await page.getByLabel('ವಸ್ತುವಿನ ಹೆಸರು').fill('Browser pantry kit')
  await page.getByLabel('ವರ್ಗ').selectOption('Food')
  await page.getByLabel('ಪ್ರಮಾಣ').fill('2 kits')
  await page.getByLabel('ಪ್ರದೇಶ').fill('North Community')
  await page.getByRole('button', { name: 'ದಾನ ಸಲ್ಲಿಸಿ' }).click()
  await expect(page.getByText('ದಾನ ಯಶಸ್ವಿಯಾಗಿ ಸಲ್ಲಿಸಲಾಗಿದೆ!')).toBeVisible()
  await page.locator('.language-switcher select').selectOption('en')

  await page.getByRole('link', { name: 'Request Help', exact: true }).click()
  await page.getByLabel('Item name').fill('Browser notebook set')
  await expect(page.locator('#request-item')).toHaveValue('Browser notebook set')
  await page.getByLabel('Category').selectOption('Education')
  await expect(page.locator('#request-item')).toHaveValue('Browser notebook set')
  await page.getByLabel('Quantity').fill('3 notebooks')
  await expect(page.locator('#request-item')).toHaveValue('Browser notebook set')
  await page.getByLabel('Locality').fill('North Community')
  await expect(page.locator('#request-item')).toHaveValue('Browser notebook set')
  await page.getByRole('button', { name: 'Submit request' }).click()
  await expect(page.getByText('Help request submitted successfully.')).toBeVisible()

  await page.getByRole('link', { name: 'Dashboard', exact: true }).click()
  await expect(page.getByText('Browser pantry kit')).toBeVisible()
  await expect(page.getByText('Browser notebook set')).toBeVisible()

  await page.getByRole('button', { name: 'Log out' }).click()
  await expect(page).toHaveURL('/')
  await page.goto('/dashboard')
  await expect(page).toHaveURL(/\/login$/)
  expect(consoleErrors).toEqual([])
})

test('notifications are private, localized, navigable, and markable read', async ({ page }) => {
  const suffix = Date.now()
  const item = `Notification pantry kit ${suffix}`
  const locality = `Notification district ${suffix}`
  const requesterEmail = `notification-requester-${suffix}@example.test`
  const donorEmail = `notification-donor-${suffix}@example.test`

  await registerAndLogin(page, 'Notification Requester', requesterEmail)
  await submitRequest(page, item, locality)
  await logout(page)

  await registerAndLogin(page, 'Notification Donor', donorEmail)
  await page.goto('/donate')
  await page.getByLabel('Item name').fill(item)
  await page.getByLabel('Category').selectOption('Food')
  await page.getByLabel('Quantity').fill('2 kits')
  await page.getByLabel('Locality').fill(locality)
  await page.getByRole('button', { name: 'Submit donation' }).click()
  await expect(page.getByText('Donation submitted successfully!')).toBeVisible()
  await logout(page)

  await login(page, requesterEmail)
  await page.locator('.language-switcher select').selectOption('kn')
  const notificationTrigger = page.locator('.notification-trigger')
  await expect(notificationTrigger).toContainText('1')
  await notificationTrigger.click()
  const donationMatch = page.getByRole('link', {
    name: 'ಒಂದು ದಾನ ನಿಮ್ಮ ಸಹಾಯ ಕೋರಿಕೆಗೆ ಹೊಂದಬಹುದು.'
  })
  await expect(donationMatch).toBeVisible()
  await donationMatch.click()
  await expect(page).toHaveURL(/\/explore#available-donations$/)

  await notificationTrigger.click()
  await page.getByRole('button', { name: 'ಓದಿದಂತೆ ಗುರುತುಮಾಡಿ' }).click()
  await expect(notificationTrigger).not.toContainText('1')
  await expect(page.getByText('ಹೊಸ ಅಧಿಸೂಚನೆಗಳಿಲ್ಲ.')).toBeVisible()

  await page.locator('.language-switcher select').selectOption('en')
  await submitRequest(page, item, locality)
  await page.goto('/explore')
  const donationCard = page.locator('.explore-card').filter({ hasText: item })
  await expect(donationCard).toBeVisible()
  await donationCard.getByRole('button', { name: 'Request this donation' }).first().click()
  await expect(page.getByText('Your request was sent to the donor.')).toBeVisible()
  await logout(page)

  await login(page, donorEmail)
  await expect(notificationTrigger).toContainText('2')
  await notificationTrigger.click()
  const requestMatch = page.getByRole('link', {
    name: 'A help request may match one of your donations.'
  })
  await expect(requestMatch).toBeVisible()
  await requestMatch.click()
  await expect(page).toHaveURL(/\/explore#matching-requests$/)
  await expect(page.locator('#matching-requests .explore-card').filter({ hasText: item })).toBeVisible()

  await notificationTrigger.click()
  const matchRequested = page.getByRole('link', {
    name: 'A community member requested a donation match.'
  })
  await expect(matchRequested).toBeVisible()
  await matchRequested.click()
  await expect(page).toHaveURL(/\/dashboard#my-matches$/)
  await expect(page.locator('#my-matches')).toBeInViewport()

  const matchCard = page.locator('.match-card').filter({ hasText: item })
  await expect(matchCard.getByText('Requested')).toBeVisible()
  await matchCard.getByRole('button', { name: 'Accept match' }).click()
  await expect(matchCard.getByText('Accepted')).toBeVisible()
  await matchCard.getByRole('button', { name: 'View status history' }).click()
  await expect(matchCard.getByRole('heading', { name: 'Status history' })).toBeVisible()
  await expect(matchCard.getByText(/Donation: Available → Requested/)).toBeVisible()
  await expect(matchCard.getByText(/Match: Created → Requested/)).toBeVisible()

  await page.locator('.language-switcher select').selectOption('kn')
  await expect(matchCard.getByRole('heading', { name: 'ಸ್ಥಿತಿ ಇತಿಹಾಸ' })).toBeVisible()
  await expect(matchCard.getByText(/ದಾನ: ಲಭ್ಯ → ಕೋರಲಾಗಿದೆ/)).toBeVisible()

  await logout(page)
  await login(page, requesterEmail)
  const requesterMatchCard = page.locator('.match-card').filter({ hasText: item })
  await expect(requesterMatchCard.getByText('ಸ್ವೀಕರಿಸಲಾಗಿದೆ')).toBeVisible()
  await requesterMatchCard.getByRole('button', { name: 'ಸ್ವೀಕೃತಿಯನ್ನು ದೃಢೀಕರಿಸಿ' }).click()
  await expect(requesterMatchCard.getByText('ದೃಢೀಕರಣ ಕಾಯುತ್ತಿದೆ')).toBeVisible()

  await logout(page)
  await login(page, donorEmail)
  const donorMatchCard = page.locator('.match-card').filter({ hasText: item })
  await donorMatchCard.getByRole('button', { name: 'ಪೂರ್ಣಗೊಂಡಿದೆ ಎಂದು ದೃಢೀಕರಿಸಿ' }).click()
  await expect(donorMatchCard.getByText('ಪೂರ್ಣಗೊಂಡಿದೆ')).toBeVisible()
  await donorMatchCard.getByRole('button', { name: 'ಸ್ಥಿತಿ ಇತಿಹಾಸ ವೀಕ್ಷಿಸಿ' }).click()
  const historyEvents = donorMatchCard.locator('.match-history-list > li')
  await expect(historyEvents).toHaveCount(8)
  await expect(historyEvents.first()).toContainText('ದಾನ: ಲಭ್ಯ → ಕೋರಲಾಗಿದೆ')
  await expect(historyEvents.last()).toContainText('ಹೊಂದಾಣಿಕೆ: ಸ್ವೀಕರಿಸಲಾಗಿದೆ → ಪೂರ್ಣಗೊಂಡಿದೆ')
})

test('donor-first journey connects two accounts through Explore, acceptance, and completion', async ({ page }) => {
  const suffix = Date.now()
  const item = `Community pantry pack ${suffix}`
  const locality = `North district ${suffix}`
  const donorEmail = `journey-donor-${suffix}@example.test`
  const requesterEmail = `journey-requester-${suffix}@example.test`

  await registerAndLogin(page, 'Journey Donor', donorEmail)
  await page.goto('/donate')
  await page.getByLabel('Item name').fill(item)
  await page.getByLabel('Category').selectOption('Food')
  await page.getByLabel('Quantity').fill('2 packs')
  await page.getByLabel('Locality').fill(locality)
  await page.getByRole('button', { name: 'Submit donation' }).click()
  await expect(page.getByText('Donation submitted successfully!')).toBeVisible()
  await logout(page)

  await registerAndLogin(page, 'Journey Requester', requesterEmail)
  await page.goto('/request-help')
  await page.getByLabel('Item name').fill(item)
  await page.getByLabel('Category').selectOption('Food')
  await page.getByLabel('Quantity').fill('1 pack')
  await page.getByLabel('Locality').fill(locality)
  await page.getByRole('button', { name: 'Submit request' }).click()
  await expect(page.getByText('Help request submitted successfully.')).toBeVisible()
  await expect(page.locator('.request-suggestions .explore-card').filter({ hasText: item })).toBeVisible()

  await page.goto('/explore')
  const donationCard = page.locator('#available-donations .explore-card').filter({ hasText: item })
  await expect(donationCard).toBeVisible()
  await expect(donationCard).not.toContainText(requesterEmail)
  await donationCard.getByRole('button', { name: 'Request this donation' }).click()
  await expect(page.getByText('Your request was sent to the donor.')).toBeVisible()
  await logout(page)

  await login(page, donorEmail)
  const notificationTrigger = page.locator('.notification-trigger')
  await expect(notificationTrigger).toContainText('2')
  await notificationTrigger.click()
  await page.getByRole('link', {
    name: 'A help request may match one of your donations.'
  }).click()
  await expect(page).toHaveURL(/\/explore#matching-requests$/)
  const matchingRequest = page.locator('#matching-requests .explore-card').filter({ hasText: item })
  await expect(matchingRequest).toBeVisible()
  await expect(matchingRequest).not.toContainText(requesterEmail)
  await notificationTrigger.click()
  await page.getByRole('link', {
    name: 'A community member requested a donation match.'
  }).click()
  await expect(page).toHaveURL(/\/dashboard#my-matches$/)

  const donorMatch = page.locator('.match-card').filter({ hasText: item })
  await expect(donorMatch.getByText('Requested')).toBeVisible()
  await expect(donorMatch.getByRole('button', { name: 'Accept match' })).toBeVisible()
  await expect(donorMatch.getByRole('button', { name: 'Decline request' })).toBeVisible()
  await donorMatch.getByRole('button', { name: 'Accept match' }).click()
  await expect(donorMatch.getByText('Accepted')).toBeVisible()
  await donorMatch.getByRole('button', { name: 'Confirm completion' }).click()
  await expect(donorMatch.getByText('Awaiting confirmation')).toBeVisible()
  await logout(page)

  await login(page, requesterEmail)
  await page.locator('.notification-trigger').click()
  await page.getByRole('link', { name: 'Your donation match was accepted.' }).click()
  await expect(page).toHaveURL(/\/dashboard#my-matches$/)
  const requesterMatch = page.locator('.match-card').filter({ hasText: item })
  await expect(requesterMatch.getByText('Accepted')).toBeVisible()
  await requesterMatch.getByRole('button', { name: 'Confirm receipt' }).click()
  await expect(requesterMatch.getByText('Completed')).toBeVisible()
  await logout(page)

  await login(page, donorEmail)
  await expect(page.locator('.match-card').filter({ hasText: item }).getByText('Completed')).toBeVisible()
})

test('donor can decline a request and requester sees the response in both activity and notifications', async ({ page }) => {
  const suffix = Date.now()
  const item = `Warm blanket ${suffix}`
  const locality = `East neighborhood ${suffix}`
  const donorEmail = `decline-donor-${suffix}@example.test`
  const requesterEmail = `decline-requester-${suffix}@example.test`

  await registerAndLogin(page, 'Decline Donor', donorEmail)
  await page.goto('/donate')
  await page.getByLabel('Item name').fill(item)
  await page.getByLabel('Category').selectOption('Clothing')
  await page.getByLabel('Quantity').fill('1 blanket')
  await page.getByLabel('Locality').fill(locality)
  await page.getByRole('button', { name: 'Submit donation' }).click()
  await expect(page.getByText('Donation submitted successfully!')).toBeVisible()
  await logout(page)

  await registerAndLogin(page, 'Decline Requester', requesterEmail)
  await page.goto('/request-help')
  await page.getByLabel('Item name').fill(item)
  await page.getByLabel('Category').selectOption('Clothing')
  await page.getByLabel('Quantity').fill('1 blanket')
  await page.getByLabel('Locality').fill(locality)
  await page.getByRole('button', { name: 'Submit request' }).click()
  await expect(page.getByText('Help request submitted successfully.')).toBeVisible()
  await page.goto('/explore')
  const donationCard = page.locator('#available-donations .explore-card').filter({ hasText: item })
  await expect(donationCard).toBeVisible()
  await donationCard.getByRole('button', { name: 'Request this donation' }).click()
  await expect(page.getByText('Your request was sent to the donor.')).toBeVisible()
  await logout(page)

  await login(page, donorEmail)
  const matchCard = page.locator('.match-card').filter({ hasText: item })
  await expect(matchCard.getByText('Requested')).toBeVisible()
  await matchCard.getByRole('button', { name: 'Decline request' }).click()
  await expect(matchCard.getByText('Declined')).toBeVisible()
  await logout(page)

  await login(page, requesterEmail)
  await page.locator('.notification-trigger').click()
  await page.getByRole('link', {
    name: 'Your donation request was declined. The help request remains open.'
  }).click()
  await expect(page).toHaveURL(/\/dashboard#my-matches$/)
  const requesterMatch = page.locator('.match-card').filter({ hasText: item })
  await expect(requesterMatch.getByText('Declined')).toBeVisible()
  const requestActivity = page.locator('.activity-record').filter({ hasText: item })
  await expect(requestActivity.getByText('Pending', { exact: true })).toBeVisible()

  await page.locator('.language-switcher select').selectOption('kn')
  await expect(requesterMatch.getByText('ತಿರಸ್ಕರಿಸಲಾಗಿದೆ')).toBeVisible()
})

test('admin dashboard is role protected, manageable, and localized', async ({ page }) => {
  const suffix = Date.now()
  const adminEmail = `admin-dashboard-${suffix}@example.test`
  const memberEmail = `admin-member-${suffix}@example.test`

  await registerAndLogin(page, 'Admin Dashboard User', adminEmail)
  await page.goto('/admin')
  await expect(page).toHaveURL(/\/dashboard$/)
  await logout(page)
  await page.goto('/admin')
  await expect(page).toHaveURL(/\/login$/)

  await registerAndLogin(page, 'Admin Management Member', memberEmail)
  await logout(page)

  const databasePath = path.join(process.env.CARECONNECT_E2E_DIR, 'browser-test.db')
  const database = new Database(databasePath)
  const promotion = database.prepare(
    "UPDATE users SET role = 'Admin' WHERE email = ?"
  ).run(adminEmail)
  database.close()
  expect(promotion.changes).toBe(1)

  await login(page, adminEmail)
  await page.goto('/admin')
  await expect(page.getByRole('heading', { name: 'Admin Dashboard', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Users', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Listings', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Reports', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Organization reviews', exact: true })).toBeVisible()
  await expect(page.getByText(memberEmail)).toBeVisible()

  const memberRow = page.locator('tr').filter({ hasText: memberEmail })
  await memberRow.getByRole('combobox').selectOption('Organisation')
  await expect(memberRow.getByRole('combobox')).toHaveValue('Organisation')

  await page.locator('.language-switcher select').selectOption('kn')
  await expect(page.getByRole('heading', {
    name: 'ನಿರ್ವಹಣಾ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್',
    exact: true
  })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'ಬಳಕೆದಾರರು', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'ಪಟ್ಟಿಗಳು', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'ವರದಿಗಳು', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'ಸಂಸ್ಥೆ ಪರಿಶೀಲನೆ', exact: true })).toBeVisible()
  await expect(page.locator('.admin-audit-list')).toContainText('ಖಾತೆಯ ಪಾತ್ರ ಬದಲಾಯಿಸಿ')
  await expect(page.locator('.admin-audit-list')).toContainText('ಬಳಕೆದಾರ')

  await page.setViewportSize({ width: 375, height: 812 })
  const hasHorizontalOverflow = await page.evaluate(() =>
    document.documentElement.scrollWidth > window.innerWidth
  )
  expect(hasHorizontalOverflow).toBe(false)
})

test('organisation profiles are gated, reviewed, localized, and responsive', async ({ page }) => {
  const suffix = Date.now()
  const organisationEmail = `organisation-${suffix}@example.test`
  const rejectedEmail = `organisation-rejected-${suffix}@example.test`
  const adminEmail = `organisation-admin-${suffix}@example.test`

  await page.goto('/organisation')
  await expect(page).toHaveURL(/\/login$/)

  await registerAndLogin(page, 'Community Organisation', organisationEmail, 'Organisation')
  await page.goto('/organisation')
  await expect(page.getByRole('heading', { name: 'Organization Profile' })).toBeVisible()
  await page.getByLabel('Organization name').fill('Community Support Centre')
  await page.getByLabel('About the organization').fill('Food and learning support for nearby families.')
  await page.getByLabel('Locality').fill('North Community')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Organization profile saved and sent for review.')).toBeVisible()
  await expect(page.locator('.page-heading')).toContainText('Pending')

  await page.getByLabel('About the organization').fill('Updated community food and learning support.')
  await page.getByLabel('Locality').fill('North District')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Organization profile saved and sent for review.')).toBeVisible()

  await page.locator('.language-switcher select').selectOption('kn')
  await expect(page.getByRole('heading', { name: 'ಸಂಸ್ಥೆಯ ಪ್ರೊಫೈಲ್' })).toBeVisible()
  await expect(page.getByLabel('ಸಂಸ್ಥೆಯ ಹೆಸರು')).toHaveValue('Community Support Centre')
  await expect(page.locator('.page-heading')).toContainText('ಬಾಕಿಯಿದೆ')
  await page.setViewportSize({ width: 375, height: 812 })
  const hasHorizontalOverflow = await page.evaluate(() =>
    document.documentElement.scrollWidth > window.innerWidth
  )
  expect(hasHorizontalOverflow).toBe(false)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.locator('.language-switcher select').selectOption('en')
  await expect(page.getByRole('heading', { name: 'Organization Profile' })).toBeVisible()
  await logout(page)

  await registerAndLogin(page, 'Second Community Organisation', rejectedEmail, 'Organisation')
  await page.goto('/organisation')
  await page.getByLabel('Organization name').fill('Second Support Centre')
  await page.getByLabel('About the organization').fill('Community education resources.')
  await page.getByLabel('Locality').fill('South Community')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Organization profile saved and sent for review.')).toBeVisible()
  await logout(page)

  await registerAndLogin(page, 'Organisation Review Admin', adminEmail)
  await page.goto('/organisation')
  await expect(page).toHaveURL(/\/dashboard$/)
  await logout(page)

  const database = new Database(path.join(process.env.CARECONNECT_E2E_DIR, 'browser-test.db'))
  const promotion = database.prepare(
    "UPDATE users SET role = 'Admin' WHERE email = ?"
  ).run(adminEmail)
  database.close()
  expect(promotion.changes).toBe(1)

  await login(page, adminEmail)
  await page.goto('/admin')
  const pendingOrganisation = page.locator('.admin-list-item').filter({ hasText: organisationEmail })
  await expect(pendingOrganisation).toContainText('Updated community food and learning support.')
  await expect(pendingOrganisation).toContainText('North District')
  await pendingOrganisation.getByRole('button', { name: 'Verify' }).click()
  await expect(pendingOrganisation).toHaveCount(0)

  const pendingRejection = page.locator('.admin-list-item').filter({ hasText: rejectedEmail })
  await expect(pendingRejection).toContainText('South Community')
  await pendingRejection.getByRole('button', { name: 'Reject' }).click()
  await expect(pendingRejection).toHaveCount(0)

  await logout(page)
  await login(page, organisationEmail)
  await page.goto('/organisation')
  await expect(page.locator('.page-heading')).toContainText('Verified')

  await logout(page)
  await login(page, rejectedEmail)
  await page.goto('/organisation')
  await expect(page.locator('.page-heading')).toContainText('Rejected')
})
