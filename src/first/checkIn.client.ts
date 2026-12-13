/** Seconds between check-ins; IntegrityMonitor kicks a player silent for longer than its CHECK_IN_SILENCE while moving */
const CHECK_IN_INTERVAL = 60;

// in ReplicatedFirst so it runs from the moment the player joins, however long the game takes to load; it requires no
// module, so nothing it waits on loads after it
const checkIn = game.GetService("ReplicatedStorage").WaitForChild("client_check_in") as RemoteEvent;
for (;;) {
	checkIn.FireServer();
	task.wait(CHECK_IN_INTERVAL);
}
