# ZiBrick in the Microsoft Store

The Store package is the same web app (zibrick.app) wrapped by PWABuilder: Windows runs it with
Edge, so Bluetooth, USB and serial ports work as in the browser, and every release of the site
reaches the Store app by itself. A new package is needed only when the manifest changes a lot
(name, icons, file types).

## Once

1. Partner Center (partner.microsoft.com/dashboard) → sign up as an individual developer.
2. Apps and games → New product → MSIX or PWA app → reserve the name **ZiBrick**.
3. Product management → Product identity: copy **Package/Identity/Name**, **Package/Identity/Publisher**
   and **Package/Properties/PublisherDisplayName**.

## The package

1. pwabuilder.com → enter `https://zibrick.app` → Package for stores → Windows → Generate.
2. Fill in the three values from Product identity; version as in package.json with a 4th zero
   (2.5.0 → 2.5.0.0); every new upload needs a higher version.
3. Download the zip: `*.msixbundle` (upload this) and `*.classic.appxbundle` (Windows 10 before 1809,
   optional).

## The listing

- Category: Education. Age rating questionnaire: no chat, no purchases, no ads; analytics only with
  consent (see below).
- Privacy policy: https://zibrick.com/privacy/
- Website: https://zibrick.com/ · Support: https://github.com/orgs/zibrick/discussions
- Screenshots (1366×768 or larger): `twa/store/tablet/*.png` (1920×1080), EN, RU, LT.
- Store logo: `twa/store/play-icon-512.png` (1:1, 300×300 or larger).

Analytics: the Play app is marked with `?src=twa` and loads no GTM. The Store app opens
`start_url` = `/`, so it behaves like the browser (cookie banner, analytics only after consent).
To treat it like the Play app, give PWABuilder the start URL `/?src=twa`.

### English

**Short description:** Drive and program LEGO MINDSTORMS, SPIKE, Technic and other robot kits from your computer.

**Description:**
ZiBrick drives and programs robot construction kits whose own apps no longer work or install: LEGO MINDSTORMS NXT, EV3 and RCX, SPIKE, Powered Up and Technic hubs, WeDo, DUPLO trains, BuWizz, SBrick, Sphero, Xiaomi Mi Robot Builder and more.

- Drive with a joystick, the keyboard or a gamepad, up to four robots at once.
- Program with blocks, or with picture tiles for children who can't read yet.
- Watch sensors live and draw charts.
- Try everything in the simulator without a robot.

Free and open source (MIT). Programs stay on your computer.

### Русский

**Краткое описание:** Управляй и программируй LEGO MINDSTORMS, SPIKE, Technic и другие наборы роботов с компьютера.

**Описание:**
ZiBrick управляет и программирует наборы роботов, родные приложения которых уже не работают или не ставятся: LEGO MINDSTORMS NXT, EV3 и RCX, SPIKE, хабы Powered Up и Technic, WeDo, поезда DUPLO, BuWizz, SBrick, Sphero, Xiaomi Mi Robot Builder и другие.

- Езди джойстиком, с клавиатуры или геймпада, до четырёх роботов сразу.
- Программируй блоками или плитками с картинками для детей, которые ещё не читают.
- Смотри датчики вживую и строй графики.
- Попробуй всё в симуляторе без робота.

Бесплатно, открытый код (MIT). Программы остаются на твоём компьютере.
