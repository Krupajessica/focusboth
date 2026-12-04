"use client";

import { FormEvent, useState } from "react";
import { TODO_CATEGORIES, TODO_PRIORITIES, addTodo, carryOver, leftover, removeTodo, setTodoStatus, todoScore, todoWeek, todosFor, type LifeData, type TodoPriority } from "@/lib/life";

const weekdayOf = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", { weekday: "long" });

/** Today's to-do list with a tick box per task, and how much of each day's list got done this week. */
export function TodoCard({ life, day, save }: { life: LifeData; day: string; save: (next: LifeData) => void }) {
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<string>("Work");
  const [priority, setPriority] = useState<TodoPriority>("Medium");
  const list = todosFor(life, day);
  const score = todoScore(life, day);
  const week = todoWeek(life, day);
  const waiting = leftover(life, day);

  function add(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return;
    save(addTodo(life, day, crypto.randomUUID(), title, category, priority));
    setTitle("");
  }

  return (
    <section className="card todo">
      <div className="card-head">
        <h2>Today&apos;s to-do</h2>
        <span className="notice">{score.total ? `${score.done} of ${score.total} done` : "Nothing on the list yet"}</span>
      </div>

      <div className="todo-grid">
        <div className="todo-main">
          <form className="todo-add" onSubmit={add}>
            <label htmlFor="todoTitle" className="sr-only">Task</label>
            <input id="todoTitle" className="input" maxLength={120} placeholder="Add a task: 25 applications, gym, call parents…" value={title} onChange={(event) => setTitle(event.target.value)} />
            <label htmlFor="todoCategory" className="sr-only">Category</label>
            <select id="todoCategory" className="input" value={category} onChange={(event) => setCategory(event.target.value)}>
              {TODO_CATEGORIES.map((item) => <option key={item}>{item}</option>)}
            </select>
            <label htmlFor="todoPriority" className="sr-only">Priority</label>
            <select id="todoPriority" className="input" value={priority} onChange={(event) => setPriority(event.target.value as TodoPriority)}>
              {TODO_PRIORITIES.map((item) => <option key={item}>{item}</option>)}
            </select>
            <button className="btn primary" type="submit" disabled={!title.trim()}>Add</button>
          </form>

          {waiting.length > 0 && (
            <button className="btn secondary todo-carry" onClick={() => save(carryOver(life, day, () => crypto.randomUUID()))}>
              Bring over {waiting.length} unfinished from {weekdayOf(waiting[0].date)}
            </button>
          )}

          <ul className="todo-list">
            {list.map((todo) => (
              <li key={todo.id} className={`is-${todo.status}`}>
                <input id={`todo-${todo.id}`} type="checkbox" checked={todo.status === "done"}
                  onChange={(event) => save(setTodoStatus(life, todo.id, event.target.checked ? "done" : "todo"))} />
                <label htmlFor={`todo-${todo.id}`}>{todo.title}</label>
                <span className="todo-tags">
                  <span className="todo-tag">{todo.category}</span>
                  <span className={`todo-tag p-${todo.priority.toLowerCase()}`}>{todo.priority}</span>
                  {todo.status === "partly" && <span className="todo-tag half">Partly done</span>}
                </span>
                <span className="todo-acts">
                  {todo.status !== "done" && (
                    <button className="todo-link" onClick={() => save(setTodoStatus(life, todo.id, todo.status === "partly" ? "todo" : "partly"))}>
                      {todo.status === "partly" ? "Not started" : "Partly"}
                    </button>
                  )}
                  <button className="todo-link" aria-label={`Remove ${todo.title}`} onClick={() => save(removeTodo(life, todo.id))}>Remove</button>
                </span>
              </li>
            ))}
          </ul>
          {list.length === 0 && <p className="notice" style={{ margin: 0 }}>Add the few things that would make today a good day. Tick them off as you go.</p>}
        </div>

        <div className="todo-side">
          <div className="todo-score"><b>{score.percent}%</b><span>of today&apos;s list</span></div>
          <div className="weekbar" role="img" aria-label={`${score.percent}% of today's list done`}><i style={{ width: `${score.percent}%` }} /></div>
          <div className="todo-week" role="img" aria-label="Share of each day's list done over the last seven days">
            {week.map((d) => (
              <div key={d.date} title={d.percent === null ? "No tasks" : `${d.done} of ${d.total} done`}>
                <span className="col"><i style={{ height: `${d.percent ?? 0}%` }} /></span>
                <small>{d.weekday}</small>
              </div>
            ))}
          </div>
          <p className="notice" style={{ margin: 0 }}>Each bar is how much of that day&apos;s list you finished. A partly done task counts as half.</p>
        </div>
      </div>
    </section>
  );
}
