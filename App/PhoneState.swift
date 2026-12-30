import AVFoundation
import UIKit

/// Lo que una web no puede leer: la batería, la temperatura y el modo de bajo consumo.
final class PhoneState {
    var onChange: ((String, Payload) -> Void)?

    init() {
        UIDevice.current.isBatteryMonitoringEnabled = true
        let center = NotificationCenter.default
        for name in [UIDevice.batteryLevelDidChangeNotification, UIDevice.batteryStateDidChangeNotification] {
            center.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in self.map { $0.onChange?("battery", $0.battery) } }
        }
        center.addObserver(forName: ProcessInfo.thermalStateDidChangeNotification, object: nil, queue: .main) { [weak self] _ in self.map { $0.onChange?("thermal", $0.thermal) } }
        center.addObserver(forName: AVAudioSession.silenceSecondaryAudioHintNotification, object: nil, queue: .main) { [weak self] note in
            let begins = (note.userInfo?[AVAudioSessionSilenceSecondaryAudioHintTypeKey] as? UInt) == AVAudioSession.SilenceSecondaryAudioHintType.begin.rawValue
            self?.onChange?("audio", ["other": begins])
        }
    }

    var battery: Payload {
        let device = UIDevice.current
        // Sin dato, el simulador dice −1.
        return ["level": Double(device.batteryLevel < 0 ? 1 : device.batteryLevel), "charging": [.charging, .full].contains(device.batteryState)]
    }

    var thermalLevel: Int {
        switch ProcessInfo.processInfo.thermalState {
        case .nominal: return 0
        case .fair: return 1
        case .serious: return 2
        case .critical: return 3
        @unknown default: return 1
        }
    }

    var thermal: Payload { ["level": thermalLevel] }

    static var model: String {
        var info = utsname()
        uname(&info)
        return withUnsafeBytes(of: &info.machine) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) }
    }

    /// Memoria que usa la app, en MB. Lo que cuenta para que iOS la cierre.
    static var memory: Double {
        var info = task_vm_info_data_t()
        var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<natural_t>.size)
        let result = withUnsafeMutablePointer(to: &info) {
            $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count) }
        }
        return result == KERN_SUCCESS ? Double(info.phys_footprint) / 1_048_576 : 0
    }
}
