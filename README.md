# Pill on time – Candy/pills dispenser robot

MECHX Mechatronics project, group 3: Alice Belleflamme, Bastien Degruson, Pierre Duquet, Dina El Khalloufi, Emilien Lelièvre, Tania Verdaguer Girones.

A dispenser with three bins (A, B, C). Stepper motors drop the pills one at a time, an IR sensor checks each one, and a web app manages the schedule, the stock and the history. The report describes the design in full; this repository holds the files behind it.

## Repository organisation

| Folder | Content |
|---|---|
| [Code/App/](Code/App/) | Web application "Pill on time": Node.js server (`backend/`), React interface (`frontend/`) and logic shared by both (`shared/`). Setup guide in [Code/App/README.md](Code/App/README.md) (French) |
| [Code/Microcontroller/](Code/Microcontroller/) | Microcontroller code: `esp32_wifi/` (ESP32: dispensing, pill check, stock, Wi-Fi), `uno_menu/` (Arduino Uno: LCD menu and rotary encoder), `tests/` (hardware test sketches) |
| [CAD/](CAD/) | SolidWorks models: `Design methodo - Final Product/` (final product designed in the Design Methodology course) and `MECHX - Prototype/` (prototype built for this project) |
| [Documentation/](Documentation/) | Communication protocol between the app, the server, the ESP32 and the Uno (`Protocol/`) and the app logo (`Logo/`). Diagrams and schematics are in the report |

## Running the code

- App: `cd Code/App`, `npm install`, then `npm run dev`. It works with a simulated ESP32, so no hardware is needed.
- Firmware: open the `.ino` files in the Arduino IDE. For the ESP32, copy `secrets.example.h` to `secrets.h` and fill in the Wi-Fi credentials.

Passwords and keys are not in the repository: `.env` and `secrets.h` stay local and are listed in `.gitignore`.
