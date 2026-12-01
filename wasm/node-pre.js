// Pass the environment of the process on to the program (Emscripten gives it its own).
Module['preRun'] = [() => { Object.assign(ENV, process.env, { CERT_THREADS: '1' }); }];
