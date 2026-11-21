import { VelopackApp } from 'velopack'

// Must run before the single-instance lock and desktop startup: installer hooks
// are short-lived processes, not another interactive application instance.
VelopackApp.build().setAutoApplyOnStartup(false).run()
