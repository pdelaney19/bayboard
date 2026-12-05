// Common generic (SAE) OBD-II trouble codes. Manufacturer-specific codes keep
// whatever description the scan tool exported.
export const DTC = {
  P0010: 'Camshaft position actuator circuit (Bank 1)', P0011: 'Camshaft timing over-advanced (Bank 1)', P0012: 'Camshaft timing over-retarded (Bank 1)',
  P0016: 'Crankshaft/camshaft position correlation (Bank 1 Sensor A)', P0017: 'Crankshaft/camshaft position correlation (Bank 1 Sensor B)',
  P0030: 'HO2S heater control circuit (Bank 1 Sensor 1)', P0036: 'HO2S heater control circuit (Bank 1 Sensor 2)',
  P0068: 'MAP/MAF – throttle position correlation', P0087: 'Fuel rail/system pressure too low', P0101: 'MAF sensor circuit range/performance',
  P0102: 'MAF sensor circuit low', P0103: 'MAF sensor circuit high', P0106: 'MAP sensor circuit range/performance', P0107: 'MAP sensor circuit low',
  P0108: 'MAP sensor circuit high', P0113: 'Intake air temperature sensor circuit high', P0117: 'Engine coolant temperature sensor circuit low',
  P0118: 'Engine coolant temperature sensor circuit high', P0121: 'Throttle position sensor A range/performance', P0122: 'Throttle position sensor A circuit low',
  P0125: 'Insufficient coolant temperature for closed loop', P0128: 'Coolant thermostat below regulating temperature',
  P0130: 'O2 sensor circuit (Bank 1 Sensor 1)', P0131: 'O2 sensor circuit low voltage (Bank 1 Sensor 1)', P0133: 'O2 sensor slow response (Bank 1 Sensor 1)',
  P0135: 'O2 sensor heater circuit (Bank 1 Sensor 1)', P0137: 'O2 sensor circuit low voltage (Bank 1 Sensor 2)', P0138: 'O2 sensor circuit high voltage (Bank 1 Sensor 2)',
  P0141: 'O2 sensor heater circuit (Bank 1 Sensor 2)', P0151: 'O2 sensor circuit low voltage (Bank 2 Sensor 1)', P0155: 'O2 sensor heater circuit (Bank 2 Sensor 1)',
  P0171: 'System too lean (Bank 1)', P0172: 'System too rich (Bank 1)', P0174: 'System too lean (Bank 2)', P0175: 'System too rich (Bank 2)',
  P0191: 'Fuel rail pressure sensor range/performance', P0201: 'Injector circuit – cylinder 1', P0217: 'Engine overtemperature condition',
  P0220: 'Throttle position sensor B circuit', P0234: 'Turbocharger overboost condition', P0299: 'Turbocharger underboost',
  P0300: 'Random/multiple cylinder misfire detected', P0301: 'Cylinder 1 misfire detected', P0302: 'Cylinder 2 misfire detected',
  P0303: 'Cylinder 3 misfire detected', P0304: 'Cylinder 4 misfire detected', P0305: 'Cylinder 5 misfire detected', P0306: 'Cylinder 6 misfire detected',
  P0307: 'Cylinder 7 misfire detected', P0308: 'Cylinder 8 misfire detected', P0325: 'Knock sensor 1 circuit (Bank 1)', P0332: 'Knock sensor 2 circuit low (Bank 2)',
  P0335: 'Crankshaft position sensor A circuit', P0340: 'Camshaft position sensor A circuit (Bank 1)', P0341: 'Camshaft position sensor A range/performance',
  P0351: 'Ignition coil A primary/secondary circuit', P0352: 'Ignition coil B primary/secondary circuit', P0353: 'Ignition coil C primary/secondary circuit',
  P0354: 'Ignition coil D primary/secondary circuit', P0400: 'EGR flow malfunction', P0401: 'EGR flow insufficient', P0402: 'EGR flow excessive',
  P0410: 'Secondary air injection system', P0411: 'Secondary air injection incorrect flow', P0420: 'Catalyst efficiency below threshold (Bank 1)',
  P0430: 'Catalyst efficiency below threshold (Bank 2)', P0440: 'EVAP system malfunction', P0441: 'EVAP incorrect purge flow',
  P0442: 'EVAP system small leak detected', P0443: 'EVAP purge control valve circuit', P0446: 'EVAP vent control circuit',
  P0449: 'EVAP vent valve/solenoid circuit', P0451: 'EVAP pressure sensor range/performance', P0455: 'EVAP system large leak detected',
  P0456: 'EVAP system very small leak detected', P0457: 'EVAP leak detected (fuel cap loose/off)', P0480: 'Cooling fan 1 control circuit',
  P0496: 'EVAP high purge flow', P0497: 'EVAP low purge flow', P0500: 'Vehicle speed sensor A', P0505: 'Idle air control system',
  P0506: 'Idle control system RPM lower than expected', P0507: 'Idle control system RPM higher than expected', P0521: 'Engine oil pressure sensor range/performance',
  P0562: 'System voltage low', P0563: 'System voltage high', P0571: 'Brake switch A circuit', P0597: 'Thermostat heater control circuit open',
  P0600: 'Serial communication link', P0606: 'Control module processor fault', P0700: 'Transmission control system (MIL request)',
  P0705: 'Transmission range sensor circuit', P0715: 'Input/turbine speed sensor circuit', P0720: 'Output speed sensor circuit',
  P0730: 'Incorrect gear ratio', P0740: 'Torque converter clutch circuit', P0741: 'Torque converter clutch stuck off', P0750: 'Shift solenoid A',
  P0755: 'Shift solenoid B', P0841: 'Transmission fluid pressure sensor/switch A range/performance', P0868: 'Transmission fluid pressure low',
  P1000: 'OBD readiness testing not complete', P2096: 'Post-catalyst fuel trim too lean (Bank 1)', P2097: 'Post-catalyst fuel trim too rich (Bank 1)',
  P2101: 'Throttle actuator control motor circuit range/performance', P2135: 'Throttle/pedal position sensor A/B voltage correlation',
  P2138: 'Throttle/pedal position sensor D/E voltage correlation', P2181: 'Cooling system performance', P2195: 'O2 sensor signal stuck lean (Bank 1 Sensor 1)',
  P2270: 'O2 sensor signal stuck lean (Bank 1 Sensor 2)', P2A00: 'O2 sensor circuit range/performance (Bank 1 Sensor 1)',
  C0035: 'Left front wheel speed sensor circuit', C0040: 'Right front wheel speed sensor circuit', C0045: 'Left rear wheel speed sensor circuit',
  C0050: 'Right rear wheel speed sensor circuit', C0265: 'EBCM motor relay circuit', U0100: 'Lost communication with ECM/PCM A',
  U0101: 'Lost communication with TCM', U0121: 'Lost communication with ABS control module', U0140: 'Lost communication with body control module',
  U0151: 'Lost communication with restraints control module', B0001: 'Driver frontal stage 1 deployment control', B1000: 'ECU malfunction (body)',
};

export const describeDtc = code => DTC[(code || '').toUpperCase()] || '';

export function dtcSystem(code) {
  return { P: 'Powertrain', B: 'Body', C: 'Chassis', U: 'Network' }[(code || '')[0]?.toUpperCase()] || '';
}
