# Privacy Policy - AmniShield Extension

**Developer:** Al-Haq Studio
**Last Updated:** December 2, 2026
**Effective Date:** December 2, 2026

## Introduction

AmniShield ("we," "our," or "us") is developed by **Al-Haq Studio**, an Islamic software studio committed to protecting your privacy while providing faith-aligned digital solutions. This Privacy Policy explains how our browser extension collects, uses, and protects your information.

## About Al-Haq Studio

**Al-Haq Studio** is a dedicated Islamic technology initiative focused on creating digital solutions that protect attention and guard values. We follow strict privacy-first, local-first principles in all aspects of our development, ensuring complete respect for user privacy and data protection.

**Developer Information:**
- **Developer Name**: Al-Haq Studio
- **Website**: https://alhaq.uk
- **Product Website**: https://amnishield.com
- **Support**: support@alhaq.uk

## Information We Collect

### Data Stored Locally
- **Settings and Preferences**: Your blocking preferences (harmful content, social media, custom keywords, focus schedules)
- **Password**: Encrypted/hashed locally for the extension lock feature
- **Custom Keywords**: User-defined blocking patterns and rules

### Data We DO NOT Collect
- Personal identification information (names, emails, accounts)
- Browsing history
- Website content or URLs visited
- User analytics or telemetry tracking data
- Any data transmitted to external servers

## How We Use Information

### Local Storage & Optional Sync
All blocking preferences, schedules, usage counters, and salted SHA-256 passcodes are stored locally using `browser.storage.local`.
- **Optional Local Companion Sync (`127.0.0.1:48192`)**: If AmniShield Desktop is running on the same computer, the extension synchronizes blocklists locally over `http://127.0.0.1:48192`.
- **Optional Supabase Cloud Pairing**: If you explicitly pair the extension with `app.amnishield.com` using a 6-digit PIN, it fetches your `policy_payload` and sends online heartbeats to Supabase (`jrgpmcomvibgklmvnxud.supabase.co`). Core filtering works 100% offline without pairing.

### Data Usage
- Settings are used to configure content blocking rules in real time.
- Password is used for local settings access authentication only.
- Custom keywords and schedules enhance personal filtering preferences.

## Data Security

### Encryption & Security
- All sensitive data is saved using browser-standard secure storage APIs.
- Passwords are hashed locally and never stored in plain text.
- No data transmission occurs outside your browser.

### Access Control
- Only you have access to your extension data.
- Stored data cannot be accessed by other websites or extensions.
- Password protection prevents unauthorized access or disabling of settings.

## Data Sharing

**Al-Haq Studio does not share, sell, or transmit any user data to third parties.** All processing occurs locally on your device. This commitment aligns with our Islamic values of trust (Amanah) and privacy protection.

## Browser Permissions

### Required Permissions
- **storage**: To save your preferences locally.
- **declarativeNetRequest**: To block inappropriate content at the network level.
- **webNavigation**: To monitor active tabs for domain and keyword evaluation.
- **alarms**: To wake up periodically to handle scheduled block timers.
- **Host permissions (`<all_urls>`)**: To apply blocking rules across websites you visit.

### Why These Permissions Are Needed
These permissions are essential for the extension's core functionality and are used only for content blocking purposes, as per Islamic principles of necessity (Darura).

## Your Rights

### Data Control
- You can modify or delete your settings at any time.
- Uninstalling the extension automatically removes all stored data.
- No account creation or registration is required to use the extension.

### Transparency
- All source code is open and auditable.
- No hidden data collection or transmission.
- Clear disclosure of all functionality.

## Islamic Compliance

### Islamic Values in Privacy
As a studio following Islamic principles, Al-Haq Studio ensures:
- **Amanah (Trust)**: We are trustworthy custodians of your local settings.
- **Hifz al-Asrar (Privacy Protection)**: We protect your private information.
- **Sidq (Truthfulness)**: Complete honesty about our practices.
- **Adl (Justice)**: Fair and ethical treatment of user data.

### Halal Technology Practices
- No deceptive practices or hidden functions.
- Transparent about all data handling.
- Respectful of user privacy rights.
- Following Islamic business ethics.

## Updates to This Policy

We may update this Privacy Policy to reflect changes in our practices or applicable law. Updates will be posted with a new "Last Updated" date. Any changes will continue to reflect our commitment to Islamic values and privacy protection.

## Contact Information

For questions about this Privacy Policy or our privacy practices:

### Privacy-Related Inquiries
- **Email**: support@amnishield.com
- **Support**: https://amnishield.com

### Company Contact
- **Al-Haq Studio**
- **Website**: https://alhaq.uk
- **GitHub**: https://github.com/alhaq-studio

## Compliance

This extension and privacy policy comply with:
- Chrome Web Store Developer Program Policies
- Firefox Add-on Policies
- GDPR (General Data Protection Regulation)
- CCPA (California Consumer Privacy Act)
- Islamic principles of privacy and data protection

## Islamic Dedication

We dedicate this work to Allah (SWT) and ask for His guidance in protecting the privacy and digital rights of the Muslim Ummah.

*"O you who believe! Avoid much suspicion, indeed some suspicions are sins. And spy not, neither backbite one another."* - **Quran 49:12**

---

**Developed by Al-Haq Studio - Islamic Technology Solutions**

*Committed to helping Muslims maintain halal browsing habits while respecting your complete privacy and data security.*

**Contact us:** https://alhaq.uk

**Barakallahu feekum** (May Allah bless you)