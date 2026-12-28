function createGracefulShutdown({ server, sessionStore, db, logger = console }) {
    let shutdownPromise;

    return function shutdown(signal) {
        if (shutdownPromise) {
            logger.info("Shutdown is already in progress; ignoring additional signal.");
            return shutdownPromise;
        }

        shutdownPromise = (async () => {
            logger.info(`Received ${signal}; stopping the HTTP server.`);

            const serverError = await new Promise(resolve => {
                try {
                    server.close(error => resolve(error || null));
                } catch (error) {
                    resolve(error);
                }
            });

            if (serverError) {
                logger.error(
                    `Unable to stop the HTTP server (${getErrorName(serverError)}); the database remains open.`
                );
                return { success: false };
            }

            logger.info("HTTP server stopped; closing the SQLite session store.");
            let success = true;

            try {
                sessionStore.close();
            } catch (error) {
                success = false;
                logger.error(`Unable to close the SQLite session store (${getErrorName(error)}).`);
            }

            try {
                db.close();
            } catch (error) {
                success = false;
                logger.error(`Unable to close the SQLite database (${getErrorName(error)}).`);
            }

            if (success) {
                logger.info("CareConnect shutdown completed.");
            }
            return { success };
        })();

        return shutdownPromise;
    };
}

function registerShutdownSignals(shutdown, signalEmitter = process, logger = console) {
    for (const signal of ["SIGINT", "SIGTERM"]) {
        signalEmitter.on(signal, () => {
            shutdown(signal).then(result => {
                if (!result.success) {
                    signalEmitter.exitCode = 1;
                }
            }).catch(error => {
                signalEmitter.exitCode = 1;
                logger.error(`Unexpected shutdown failure (${getErrorName(error)}).`);
            });
        });
    }
}

function getErrorName(error) {
    return error instanceof Error ? error.name : "UnknownError";
}

module.exports = { createGracefulShutdown, registerShutdownSignals };
